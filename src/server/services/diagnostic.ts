import type { Db } from "@/server/db";
import { deriveMasteryState, isProvisional } from "@/domain/mastery";
import { completeSessionTx } from "./practice";
import { countWords } from "./writing";
import { ServiceError, type StudentCtx } from "./types";

export const DIAGNOSTIC_MIN_WORDS = 50;

/** Start the diagnostic or resume the open one. Items are fixed at start, ordered by skill. */
export async function startOrResumeDiagnostic(db: Db, student: StudentCtx, planItemId?: string) {
  const open = await db.diagnosticAssessment.findFirst({
    where: { studentId: student.id, status: "IN_PROGRESS" },
    orderBy: { startedAt: "desc" },
  });
  if (open) return open;

  if (planItemId) {
    const owned = await db.dailyPlanItem.findFirst({ where: { id: planItemId, plan: { studentId: student.id } } });
    if (!owned) throw new ServiceError("NOT_FOUND", "Plan item not found");
  }
  const items = await db.exercise.findMany({
    where: { isDiagnostic: true },
    include: { skill: { select: { sortOrder: true } } },
  });
  items.sort((a, b) => a.skill.sortOrder - b.skill.sortOrder || a.difficulty - b.difficulty || a.id.localeCompare(b.id));

  return db.$transaction(async (tx) => {
    const session = await tx.studySession.create({
      data: {
        studentId: student.id,
        kind: "DIAGNOSTIC",
        exerciseIds: items.map((e) => e.id),
        dailyPlanItemId: planItemId ?? null,
      },
    });
    return tx.diagnosticAssessment.create({ data: { studentId: student.id, studySessionId: session.id } });
  });
}

export async function getDiagnosticPrompt(db: Db) {
  const prompt = await db.writingPrompt.findFirst({ where: { isDiagnostic: true }, orderBy: { id: "asc" } });
  if (!prompt) throw new ServiceError("NOT_FOUND", "Diagnostic writing prompt missing — run the seed");
  return prompt;
}

export type DiagnosticSkillResult = {
  skillCode: string;
  skillName: string;
  correct: number;
  total: number;
  masteryState: string;
  provisional: boolean;
};

/** Finish the diagnostic: all closed items answered + writing sample stored verbatim. */
export async function completeDiagnostic(
  db: Db,
  student: StudentCtx,
  input: { assessmentId: string; writing: string; timeSpentSec?: number },
  now = new Date(),
) {
  const assessment = await db.diagnosticAssessment.findFirst({
    where: { id: input.assessmentId, studentId: student.id },
    include: { studySession: { include: { attempts: { include: { exercise: { include: { skill: true } } } } } } },
  });
  if (!assessment) throw new ServiceError("NOT_FOUND", "Assessment not found");
  if (assessment.status === "COMPLETED") throw new ServiceError("CONFLICT", "Diagnostic already completed");

  const session = assessment.studySession;
  if (session.attempts.length < session.exerciseIds.length) {
    throw new ServiceError("INVALID", "Answer every question before finishing the diagnostic");
  }
  const wordCount = countWords(input.writing);
  if (wordCount < DIAGNOSTIC_MIN_WORDS) {
    throw new ServiceError("INVALID", `Please write at least ${DIAGNOSTIC_MIN_WORDS} words so the sample can be evaluated`);
  }
  const prompt = await getDiagnosticPrompt(db);

  // Per-skill summary from the actual attempts.
  const bySkill = new Map<string, { code: string; name: string; skillId: string; correct: number; total: number }>();
  for (const a of session.attempts) {
    const s = a.exercise.skill;
    const row = bySkill.get(s.code) ?? { code: s.code, name: s.name, skillId: s.id, correct: 0, total: 0 };
    row.total += 1;
    row.correct += a.isCorrect ? 1 : 0;
    bySkill.set(s.code, row);
  }
  const states = await db.studentSkill.findMany({ where: { studentId: student.id } });
  const stateBySkill = new Map(states.map((s) => [s.skillId, s]));
  const skills: DiagnosticSkillResult[] = [...bySkill.values()].map((r) => {
    const st = stateBySkill.get(r.skillId);
    const evidence = st
      ? { proficiency: st.proficiency, evidenceCount: st.evidenceCount, distinctDays: st.distinctDays, lastPracticeDay: st.lastPracticeDay, recentScores: st.recentScores }
      : null;
    return {
      skillCode: r.code,
      skillName: r.name,
      correct: r.correct,
      total: r.total,
      masteryState: evidence ? deriveMasteryState(evidence) : "NOT_ASSESSED",
      provisional: evidence ? isProvisional(evidence) : true,
    };
  });

  return db.$transaction(async (tx) => {
    const submission = await tx.writingSubmission.create({
      data: {
        studentId: student.id,
        promptId: prompt.id,
        promptSnapshot: prompt.prompt,
        taskType: prompt.taskType,
        context: "DIAGNOSTIC",
        response: input.writing,
        wordCount,
        timeSpentSec: input.timeSpentSec,
        createdAt: now,
      },
    });
    await completeSessionTx(tx, session.id, session.dailyPlanItemId, now);
    const summary = { skills, writingSubmissionId: submission.id, writingStatus: "AWAITING_EVALUATION" };
    await tx.diagnosticAssessment.update({
      where: { id: assessment.id },
      data: { status: "COMPLETED", completedAt: now, resultSummary: summary },
    });
    await tx.studentProfile.update({ where: { id: student.id }, data: { diagnosticCompletedAt: now } });
    // Today's plan is kept (the 90-minute budget is already partly used by the diagnostic);
    // tomorrow's plan is generated from the new evidence.
    return summary;
  });
}

export async function getLatestDiagnostic(db: Db, studentId: string) {
  return db.diagnosticAssessment.findFirst({ where: { studentId }, orderBy: { startedAt: "desc" } });
}
