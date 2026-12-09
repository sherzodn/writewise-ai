import type { Db } from "@/server/db";
import { buildDailyPlan, planTotal, PLAN_POLICY } from "@/domain/daily-plan";
import { computePriority, PRIORITY_POLICY, rankPriorities, type SkillPriority } from "@/domain/priority";
import { recurrenceWeight, rankMistakes } from "@/domain/mistakes";
import { daysBetween, localDay } from "@/domain/dates";
import { recentMean } from "@/domain/mastery";
import { countVocabulary } from "./vocabulary";
import { countCollocations } from "./collocations";
import { openAvailability } from "./open-production";
import { applyWeekFocus, mockExamDue } from "@/domain/curriculum";
import { getProgramme, type ProgrammeStatus } from "./programme";
import type { StudentCtx } from "./types";

const WINDOW_DAYS = 14;

/** Priority for every practice-enabled skill, computed from persisted evidence only. */
export async function computeSkillPriorities(db: Db, studentId: string, now = new Date()): Promise<Map<string, SkillPriority>> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 24 * 3600_000);
  const [skills, states, attempts, occurrences] = await Promise.all([
    db.skill.findMany({ where: { practiceEnabled: true } }),
    db.studentSkill.findMany({ where: { studentId } }),
    db.exerciseAttempt.findMany({
      where: { studentId, createdAt: { gte: since } },
      select: { exercise: { select: { skillId: true } } },
    }),
    db.mistakeOccurrence.findMany({
      where: { occurredAt: { gte: since }, mistake: { studentId } },
      select: { mistake: { select: { skillId: true, occurrenceCount: true } } },
    }),
  ]);
  const stateBySkill = new Map(states.map((s) => [s.skillId, s]));
  const attemptsBySkill = new Map<string, number>();
  for (const a of attempts) attemptsBySkill.set(a.exercise.skillId, (attemptsBySkill.get(a.exercise.skillId) ?? 0) + 1);
  const mistakesBySkill = new Map<string, number>();
  for (const o of occurrences) {
    if (!o.mistake.skillId) continue;
    mistakesBySkill.set(o.mistake.skillId, (mistakesBySkill.get(o.mistake.skillId) ?? 0) + recurrenceWeight(o.mistake.occurrenceCount));
  }

  const result = new Map<string, SkillPriority>();
  for (const skill of skills) {
    const st = stateBySkill.get(skill.id);
    result.set(
      skill.code,
      computePriority(
        {
          skillCode: skill.code,
          skillName: skill.name,
          skillNameUz: skill.nameUz,
          ieltsImportance: skill.ieltsImportance,
          prerequisiteWeight: skill.prerequisiteWeight,
          recentScores: st?.recentScores ?? [],
          evidenceCount: st?.evidenceCount ?? 0,
          lastPracticedAt: st?.lastPracticedAt ?? null,
          weightedRecentMistakes: mistakesBySkill.get(skill.id) ?? 0,
          recentAttempts: attemptsBySkill.get(skill.id) ?? 0,
        },
        now,
      ),
    );
  }
  return result;
}

/** Today's plan for the student's local date, generated once and then persisted. */
export async function getOrCreateTodayPlan(db: Db, student: StudentCtx, now = new Date()) {
  const planDate = localDay(now, student.timezone);
  const include = { items: { orderBy: { position: "asc" as const }, include: { skill: true } } };
  const existing = await db.dailyPlan.findUnique({
    where: { studentId_planDate: { studentId: student.id, planDate } },
    include,
  });
  if (existing) return existing;

  const [priorities, skills, vocab, mistakes, writingCount, collCards, open, sentenceState, lastWriting, programme] = await Promise.all([
    computeSkillPriorities(db, student.id, now),
    db.skill.findMany({ where: { practiceEnabled: true } }),
    countVocabulary(db, student.id, now),
    db.mistake.findMany({ where: { studentId: student.id, status: { in: ["ACTIVE", "IMPROVING"] } } }),
    db.writingPrompt.count({ where: { isDiagnostic: false } }),
    countCollocations(db, student.id, now),
    openAvailability(db),
    db.studentSkill.findFirst({ where: { studentId: student.id, skill: { code: "sentence.construction" } } }),
    db.writingSubmission.findFirst({ where: { studentId: student.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    getProgramme(db, student, now),
  ]);
  const ranked = (cat: string) =>
    rankPriorities(skills.filter((s) => s.category === cat).map((s) => priorities.get(s.code)!).filter(Boolean));
  // The week's focus skills (and weak earlier ones carried over) rank higher, with the reason saying so.
  const byCategory = (cat: string) => (programme ? applyWeekFocus(ranked(cat), programme.focus, programme.weekDef.title) : ranked(cat));

  const drafts = buildDailyPlan({
    budgetMinutes: student.dailyMinutes,
    diagnosticCompleted: Boolean(student.diagnosticCompletedAt),
    vocabDue: vocab.due,
    vocabNewAvailable: vocab.newAvailable,
    grammar: byCategory("GRAMMAR"),
    collocation: byCategory("COLLOCATION")[0] ?? null,
    sentence: byCategory("SENTENCE")[0] ?? null,
    activeMistakes: rankMistakes(mistakes).map((m) => ({ patternKey: m.patternKey, title: m.title, occurrenceCount: m.occurrenceCount })),
    writingAvailable: writingCount > 0,
    collocationCards: { due: collCards.due, newAvailable: collCards.newAvailable },
    sentenceGymAvailable: open.gym,
    paragraphLabAvailable: open.lab,
    sentenceEvidence: sentenceState
      ? { evidenceCount: sentenceState.evidenceCount, recentMean: recentMean(sentenceState.recentScores) }
      : { evidenceCount: 0, recentMean: null },
    daysSinceFullWriting: lastWriting ? Math.floor(daysBetween(lastWriting.createdAt, now)) : null,
    programme: programme ? await programmeInput(db, student, programme) : undefined,
  });
  const total = planTotal(drafts);
  if (total > student.dailyMinutes) throw new Error(`Plan exceeds budget (${total} > ${student.dailyMinutes})`);
  const skillIdByCode = new Map(skills.map((s) => [s.code, s.id]));

  try {
    return await db.dailyPlan.create({
      data: {
        studentId: student.id,
        planDate,
        budgetMinutes: student.dailyMinutes,
        totalMinutes: total,
        policyVersion: `${PLAN_POLICY.version}+${PRIORITY_POLICY.version}`,
        generatedAt: now,
        items: {
          create: drafts.map((d, i) => ({
            position: i,
            activity: d.activity,
            skillId: d.skillCode ? (skillIdByCode.get(d.skillCode) ?? null) : null,
            patternKey: d.patternKey,
            minutes: d.minutes,
            priorityScore: d.priorityScore,
            reason: d.reason,
            reasonUz: d.reasonUz,
          })),
        },
      },
      include,
    });
  } catch {
    // Two concurrent requests raced to create today's plan: return the winner.
    return db.dailyPlan.findUniqueOrThrow({ where: { studentId_planDate: { studentId: student.id, planDate } }, include });
  }
}

export type TodayPlan = Awaited<ReturnType<typeof getOrCreateTodayPlan>>;

export async function getPlanItemForStudent(db: Db, studentId: string, itemId: string) {
  return db.dailyPlanItem.findFirst({ where: { id: itemId, plan: { studentId } }, include: { skill: true } });
}

const TASK_LABEL = { TASK1: "Task 1", TASK2: "Task 2" } as const;

/** Programme facts for today's plan: week, writing focus, due checkpoint, due mock exam. */
async function programmeInput(db: Db, student: StudentCtx, programme: ProgrammeStatus) {
  const w = programme.weekDef;
  const recentMocks = await db.mockExam.findMany({
    where: {
      studentId: student.id,
      status: "SUBMITTED",
      submittedAt: { gte: new Date(Date.parse(`${programme.window.startDay}T00:00:00Z`) - 15 * 3_600_000) },
    },
    select: { submittedAt: true },
  });
  const mocksThisWeek = recentMocks.filter((m) => m.submittedAt && localDay(m.submittedAt, student.timezone) >= programme.window.startDay).length;
  const types = w.questionTypes.map((q) => q.replace(/_/g, " ")).join(", ");
  return {
    week: programme.week,
    weekTitle: w.title,
    writingFocus: w.writingTaskType ? `${TASK_LABEL[w.writingTaskType]}${types ? ` (${types})` : ""}` : null,
    checkpointDue: programme.checkpointDue,
    mockDue: mockExamDue({
      day: programme.day,
      week: w,
      checkpointNeedsMock: programme.checkpointDue !== null || programme.checkpointAwaitingMock !== null,
      mocksSubmittedThisWeek: mocksThisWeek,
      budgetMinutes: student.dailyMinutes,
    }),
  };
}

