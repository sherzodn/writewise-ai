import type { Db } from "@/server/db";
import { INITIAL_SRS_STATE, scheduleReview, type ReviewQuality } from "@/domain/srs";
import { collocationQualities, judgeCollocationRecall, type CollocationVerdict } from "@/domain/collocation-recall";
import { localDay } from "@/domain/dates";
import { recordSkillObservation } from "./skills";
import { ServiceError, type StudentCtx } from "./types";

/** New collocations introduced per local day (kept below vocabulary to avoid overload). */
export const COLLOCATION_SRS_POLICY = { newCardsPerDay: 5, skillDifficulty: 3 } as const;

export interface CollocationCardDTO {
  collocationId: string;
  meaning: string;
  gappedExample: string;
  pattern: string;
  uzbek: string | null;
  isNew: boolean;
}

export interface CollocationRevealDTO {
  verdict: CollocationVerdict;
  phrase: string;
  answer: string;
  otherAnswers: string[];
  example: string;
  wrongAlternatives: string[];
  allowedQualities: ReviewQuality[];
}

const showUz = (s: StudentCtx) => s.languageMode !== "IMMERSION";

async function introducedToday(db: Db, student: StudentCtx, now: Date) {
  const today = localDay(now, student.timezone);
  const recent = await db.studentCollocation.findMany({
    where: { studentId: student.id, createdAt: { gte: new Date(now.getTime() - 36 * 3600_000) } },
    select: { createdAt: true },
  });
  return recent.filter((r) => localDay(r.createdAt, student.timezone) === today).length;
}

/** Due cards first (oldest due first), then new collocations up to the daily cap. */
export async function getCollocationQueue(db: Db, student: StudentCtx, now = new Date()): Promise<CollocationCardDTO[]> {
  const due = await db.studentCollocation.findMany({
    where: { studentId: student.id, dueAt: { lte: now } },
    include: { collocation: true },
    orderBy: { dueAt: "asc" },
  });
  const newCap = Math.max(0, COLLOCATION_SRS_POLICY.newCardsPerDay - (await introducedToday(db, student, now)));
  const seen = await db.studentCollocation.findMany({ where: { studentId: student.id }, select: { collocationId: true } });
  const fresh = newCap
    ? await db.collocation.findMany({
        where: { id: { notIn: seen.map((s) => s.collocationId) }, gappedExample: { not: "" } },
        orderBy: { sortOrder: "asc" },
        take: newCap,
      })
    : [];
  const toCard = (c: (typeof fresh)[number], isNew: boolean): CollocationCardDTO => ({
    collocationId: c.id,
    meaning: c.meaning,
    gappedExample: c.gappedExample,
    pattern: c.pattern,
    uzbek: showUz(student) ? c.uzbek : null,
    isNew,
  });
  return [...due.map((d) => toCard(d.collocation, false)), ...fresh.map((f) => toCard(f, true))];
}

export async function countCollocations(db: Db, studentId: string, now = new Date()) {
  const [due, seen, total] = await Promise.all([
    db.studentCollocation.count({ where: { studentId, dueAt: { lte: now } } }),
    db.studentCollocation.count({ where: { studentId } }),
    db.collocation.count({ where: { gappedExample: { not: "" } } }),
  ]);
  return { due, newAvailable: Math.max(0, total - seen), learned: seen };
}

async function loadCollocation(db: Db, id: string) {
  const c = await db.collocation.findUnique({ where: { id } });
  if (!c || !c.gappedExample) throw new ServiceError("NOT_FOUND", "Collocation not found");
  return c;
}

/** Check a typed recall without changing any state, and reveal the answer. */
export async function revealCollocation(db: Db, input: { collocationId: string; response: string }): Promise<CollocationRevealDTO> {
  const c = await loadCollocation(db, input.collocationId);
  const verdict = judgeCollocationRecall(input.response, c);
  return {
    verdict,
    phrase: c.phrase,
    answer: c.acceptedAnswers[0],
    otherAnswers: c.acceptedAnswers.slice(1),
    example: c.example,
    wrongAlternatives: c.wrongAlternatives,
    allowedQualities: collocationQualities(verdict),
  };
}

/** Record a review. The verdict is recomputed on the server; a quality it does not allow is rejected. */
export async function submitCollocationReview(
  db: Db,
  student: StudentCtx,
  input: { collocationId: string; response: string; quality: ReviewQuality },
  now = new Date(),
) {
  const c = await loadCollocation(db, input.collocationId);
  const verdict = judgeCollocationRecall(input.response, c);
  if (!collocationQualities(verdict).includes(input.quality)) throw new ServiceError("INVALID", "That rating is not available for this answer");
  const skill = await db.skill.findUnique({ where: { code: "collocation.academic" } });

  return db.$transaction(async (tx) => {
    const existing = await tx.studentCollocation.findUnique({
      where: { studentId_collocationId: { studentId: student.id, collocationId: c.id } },
    });
    if (existing && existing.dueAt > now) throw new ServiceError("CONFLICT", "This collocation is not due yet");
    if (!existing && (await introducedToday(db, student, now)) >= COLLOCATION_SRS_POLICY.newCardsPerDay) {
      throw new ServiceError("LIMIT", "You have already started today's new collocations");
    }
    const prev = existing ?? { ...INITIAL_SRS_STATE };
    const next = scheduleReview(
      { status: prev.status, intervalDays: prev.intervalDays, ease: prev.ease, consecutiveCorrect: prev.consecutiveCorrect, lapses: prev.lapses },
      input.quality,
      now,
    );
    const data = {
      status: next.status,
      intervalDays: next.intervalDays,
      ease: next.ease,
      consecutiveCorrect: next.consecutiveCorrect,
      lapses: next.lapses,
      dueAt: next.dueAt,
      lastQuality: input.quality,
      lastReviewedAt: now,
    };
    const sc = existing
      ? await tx.studentCollocation.update({ where: { id: existing.id }, data: { ...data, reviewCount: { increment: 1 } } })
      : await tx.studentCollocation.create({ data: { studentId: student.id, collocationId: c.id, ...data, reviewCount: 1, createdAt: now } });
    await tx.collocationReview.create({
      data: {
        studentCollocationId: sc.id,
        response: input.response.slice(0, 200),
        wasCorrect: verdict === "correct",
        quality: input.quality,
        intervalBefore: prev.intervalDays,
        intervalAfter: next.intervalDays,
        reviewedAt: now,
      },
    });
    if (skill) {
      const score = verdict === "correct" ? 1 : verdict === "wrong_form" ? 0.5 : 0;
      await recordSkillObservation(tx, student.id, skill.id, { score, difficulty: COLLOCATION_SRS_POLICY.skillDifficulty, day: localDay(now, student.timezone) }, now);
    }
    return { dueAt: sc.dueAt, intervalDays: sc.intervalDays, status: sc.status };
  });
}

/** Mark today's collocation plan item done once the queue is empty. */
export async function completeCollocationPlanItem(db: Db, student: StudentCtx, planItemId: string, now = new Date()) {
  const item = await db.dailyPlanItem.findFirst({
    where: { id: planItemId, plan: { studentId: student.id }, activity: "COLLOCATION_SRS" },
  });
  if (!item) throw new ServiceError("NOT_FOUND", "Plan item not found");
  if ((await getCollocationQueue(db, student, now)).length > 0) throw new ServiceError("INVALID", "Finish the remaining cards first");
  await db.dailyPlanItem.update({ where: { id: item.id }, data: { status: "DONE", completedAt: now } });
}
