import type { Db } from "@/server/db";
import { normalizeAnswer } from "@/domain/evaluate";
import { INITIAL_SRS_STATE, scheduleReview, type ReviewQuality } from "@/domain/srs";
import { PLAN_POLICY } from "@/domain/daily-plan";
import { localDay } from "@/domain/dates";
import { recordSkillObservation } from "./skills";
import { ServiceError, type StudentCtx } from "./types";

export type RecallVerdict = "correct" | "wrong_form" | "incorrect";

export interface VocabCardDTO {
  itemId: string;
  definition: string;
  gappedExample: string;
  partOfSpeech: string;
  uzbek: string | null;
  firstLetter: string;
  isNew: boolean;
}

export interface VocabRevealDTO {
  verdict: RecallVerdict;
  headword: string;
  correctForm: string;
  example: string;
  ipa: string | null;
  uzbek: string | null;
  collocations: string[];
  synonyms: { word: string; note: string }[];
  commonErrors: string[];
  /** Qualities the student may choose given the verdict. */
  allowedQualities: ReviewQuality[];
}

export function judgeRecall(
  response: string,
  item: { headword: string; acceptedForms: string[]; wordFamily: string[] },
): RecallVerdict {
  const r = normalizeAnswer(response);
  if (!r) return "incorrect";
  if (item.acceptedForms.some((f) => normalizeAnswer(f) === r)) return "correct";
  const base = normalizeAnswer(item.headword);
  const family = item.wordFamily.map((w) => normalizeAnswer(w.replace(/\s*\(.*\)$/, "")));
  // Right word, wrong form (e.g. "fluctuate" for "fluctuated", "fluctuation" for "fluctuated").
  if (r === base || family.includes(r) || (r.length >= base.length - 1 && r.startsWith(base.slice(0, -1)))) {
    return "wrong_form";
  }
  return "incorrect";
}

export function allowedQualities(v: RecallVerdict): ReviewQuality[] {
  if (v === "incorrect") return ["AGAIN"];
  if (v === "wrong_form") return ["AGAIN", "DIFFICULT"];
  return ["AGAIN", "DIFFICULT", "GOOD", "EASY"];
}

const showUz = (s: StudentCtx) => s.languageMode !== "IMMERSION";

/** Due cards first (oldest due first), then new words up to the daily cap. */
export async function getReviewQueue(db: Db, student: StudentCtx, now = new Date()) {
  const due = await db.studentVocabulary.findMany({
    where: { studentId: student.id, dueAt: { lte: now } },
    include: { vocabularyItem: true },
    orderBy: { dueAt: "asc" },
  });
  const today = localDay(now, student.timezone);
  // New words introduced on the student's local "today" (36h window covers any time zone offset).
  const recent = await db.studentVocabulary.findMany({
    where: { studentId: student.id, createdAt: { gte: new Date(now.getTime() - 36 * 3600_000) } },
    select: { createdAt: true },
  });
  const introducedToday = recent.filter((r) => localDay(r.createdAt, student.timezone) === today).length;
  const newCap = Math.max(0, PLAN_POLICY.newCardsPerDay - introducedToday);
  const seen = await db.studentVocabulary.findMany({ where: { studentId: student.id }, select: { vocabularyItemId: true } });
  const fresh = newCap
    ? await db.vocabularyItem.findMany({
        where: { id: { notIn: seen.map((s) => s.vocabularyItemId) } },
        orderBy: { sortOrder: "asc" },
        take: newCap,
      })
    : [];

  const toCard = (item: (typeof fresh)[number], isNew: boolean): VocabCardDTO => ({
    itemId: item.id,
    definition: item.definition,
    gappedExample: item.gappedExample,
    partOfSpeech: item.partOfSpeech,
    uzbek: showUz(student) ? item.uzbek : null,
    firstLetter: item.headword.charAt(0),
    isNew,
  });
  return [...due.map((d) => toCard(d.vocabularyItem, false)), ...fresh.map((f) => toCard(f, true))];
}

export async function countVocabulary(db: Db, studentId: string, now = new Date()) {
  const [due, seen, total] = await Promise.all([
    db.studentVocabulary.count({ where: { studentId, dueAt: { lte: now } } }),
    db.studentVocabulary.count({ where: { studentId } }),
    db.vocabularyItem.count(),
  ]);
  return { due, newAvailable: Math.max(0, total - seen), learned: seen };
}

/** Check a typed recall without changing any state, and reveal the answer. */
export async function revealCard(db: Db, student: StudentCtx, input: { itemId: string; response: string }): Promise<VocabRevealDTO> {
  const item = await db.vocabularyItem.findUnique({ where: { id: input.itemId } });
  if (!item) throw new ServiceError("NOT_FOUND", "Word not found");
  const verdict = judgeRecall(input.response, item);
  return {
    verdict,
    headword: item.headword,
    correctForm: item.acceptedForms[0],
    example: item.example,
    ipa: item.ipa,
    uzbek: student.languageMode === "IMMERSION" ? null : item.uzbek,
    collocations: item.collocations,
    synonyms: item.synonyms as { word: string; note: string }[],
    commonErrors: item.commonErrors,
    allowedQualities: allowedQualities(verdict),
  };
}

/** Record a review. The verdict is recomputed server-side; a quality the verdict does not allow is rejected. */
export async function submitReview(
  db: Db,
  student: StudentCtx,
  input: { itemId: string; response: string; quality: ReviewQuality },
  now = new Date(),
) {
  const item = await db.vocabularyItem.findUnique({ where: { id: input.itemId } });
  if (!item) throw new ServiceError("NOT_FOUND", "Word not found");
  const verdict = judgeRecall(input.response, item);
  if (!allowedQualities(verdict).includes(input.quality)) {
    throw new ServiceError("INVALID", "That rating is not available for this answer");
  }
  const skill = await db.skill.findUnique({ where: { code: "vocabulary.active_recall" } });

  return db.$transaction(async (tx) => {
    const existing = await tx.studentVocabulary.findUnique({
      where: { studentId_vocabularyItemId: { studentId: student.id, vocabularyItemId: item.id } },
    });
    if (existing && existing.dueAt > now) throw new ServiceError("CONFLICT", "This word is not due yet");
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
    const sv = existing
      ? await tx.studentVocabulary.update({ where: { id: existing.id }, data: { ...data, reviewCount: { increment: 1 } } })
      : await tx.studentVocabulary.create({
          data: { studentId: student.id, vocabularyItemId: item.id, ...data, reviewCount: 1, createdAt: now },
        });
    await tx.vocabularyReview.create({
      data: {
        studentVocabularyId: sv.id,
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
      await recordSkillObservation(tx, student.id, skill.id, { score, difficulty: item.cefr === "C1" ? 4 : item.cefr === "B2" ? 3 : 2, day: localDay(now, student.timezone) }, now);
    }
    return { dueAt: sv.dueAt, intervalDays: sv.intervalDays, status: sv.status };
  });
}

/** Mark today's vocabulary plan item done once the queue is empty. */
export async function completeVocabPlanItem(db: Db, student: StudentCtx, planItemId: string, now = new Date()) {
  const item = await db.dailyPlanItem.findFirst({
    where: { id: planItemId, plan: { studentId: student.id }, activity: "VOCAB_SRS" },
  });
  if (!item) throw new ServiceError("NOT_FOUND", "Plan item not found");
  const remaining = await getReviewQueue(db, student, now);
  if (remaining.length > 0) throw new ServiceError("INVALID", "Finish the remaining cards first");
  await db.dailyPlanItem.update({ where: { id: item.id }, data: { status: "DONE", completedAt: now } });
}
