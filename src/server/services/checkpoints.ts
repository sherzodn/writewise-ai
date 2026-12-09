import type { Db } from "@/server/db";
import { mockWritingBand } from "@/domain/curriculum";
import { getProgramme } from "./programme";
import { ServiceError, type StudentCtx } from "./types";

/**
 * Checkpoints at programme days 30, 60 and 90 (Phase 4): the diagnostic's closed items again, so
 * results are directly comparable (a practice effect is possible and is stated in the UI), plus a
 * timed mock exam that is linked when started. Answers are withheld until the retest is finished.
 */

/** Start the due checkpoint's closed retest, or resume the one in progress. */
export async function startOrResumeCheckpoint(db: Db, student: StudentCtx, planItemId?: string, now = new Date()) {
  const open = await db.checkpoint.findFirst({ where: { studentId: student.id, completedAt: null }, orderBy: { number: "desc" } });
  if (open) return open;

  const programme = await getProgramme(db, student, now);
  const number = programme?.checkpointDue ?? null;
  if (!number) throw new ServiceError("CONFLICT", "No checkpoint is due yet.");
  if (planItemId) {
    const item = await db.dailyPlanItem.findFirst({ where: { id: planItemId, plan: { studentId: student.id }, activity: "CHECKPOINT" } });
    if (!item) throw new ServiceError("NOT_FOUND", "Plan item not found");
  }
  const items = await db.exercise.findMany({ where: { isDiagnostic: true }, include: { skill: { select: { sortOrder: true } } } });
  items.sort((a, b) => a.skill.sortOrder - b.skill.sortOrder || a.difficulty - b.difficulty || a.id.localeCompare(b.id));

  try {
    return await db.$transaction(async (tx) => {
      const session = await tx.studySession.create({
        data: { studentId: student.id, kind: "CHECKPOINT", exerciseIds: items.map((e) => e.id), dailyPlanItemId: planItemId ?? null, startedAt: now },
      });
      return tx.checkpoint.create({ data: { studentId: student.id, number, studySessionId: session.id, startedAt: now } });
    });
  } catch {
    // Concurrent start (unique studentId+number): return the winner.
    return db.checkpoint.findUniqueOrThrow({ where: { studentId_number: { studentId: student.id, number } } });
  }
}

type SkillScore = { skillCode: string; skillName: string; correct: number; total: number };

async function sessionScores(db: Db, sessionId: string): Promise<SkillScore[]> {
  const attempts = await db.exerciseAttempt.findMany({
    where: { studySessionId: sessionId },
    include: { exercise: { include: { skill: { select: { code: true, name: true, sortOrder: true } } } } },
  });
  const by = new Map<string, SkillScore & { order: number }>();
  for (const a of attempts) {
    const s = a.exercise.skill;
    const row = by.get(s.code) ?? { skillCode: s.code, skillName: s.name, correct: 0, total: 0, order: s.sortOrder };
    row.total += 1;
    row.correct += a.isCorrect ? 1 : 0;
    by.set(s.code, row);
  }
  return [...by.values()]
    .sort((a, b) => a.order - b.order)
    .map((r) => ({ skillCode: r.skillCode, skillName: r.skillName, correct: r.correct, total: r.total }));
}

export interface CheckpointColumn {
  label: string;
  /** Per-skill closed scores; empty when that assessment has no closed items yet. */
  skills: SkillScore[];
  /** Estimated writing band: diagnostic essay band, or the mock exam's combined estimate. */
  writingBand: number | null;
  writingNote: string;
}

/** Diagnostic baseline and every finished checkpoint side by side (same items, so comparable). */
export async function checkpointComparison(db: Db, student: StudentCtx): Promise<CheckpointColumn[]> {
  const [diagnostic, checkpoints] = await Promise.all([
    db.diagnosticAssessment.findFirst({ where: { studentId: student.id, status: "COMPLETED" }, orderBy: { completedAt: "desc" } }),
    db.checkpoint.findMany({
      where: { studentId: student.id, completedAt: { not: null } },
      orderBy: { number: "asc" },
      include: {
        mockExam: {
          include: {
            task1Submission: { include: { evaluation: { select: { overallBand: true } } } },
            task2Submission: { include: { evaluation: { select: { overallBand: true } } } },
          },
        },
      },
    }),
  ]);
  const columns: CheckpointColumn[] = [];
  if (diagnostic) {
    const summary = (diagnostic.resultSummary ?? {}) as { writingSubmissionId?: string };
    const essay = summary.writingSubmissionId
      ? await db.writingEvaluation.findFirst({ where: { submissionId: summary.writingSubmissionId, studentId: student.id }, select: { overallBand: true } })
      : null;
    columns.push({
      label: "Diagnostic",
      skills: await sessionScores(db, diagnostic.studySessionId),
      writingBand: essay ? Number(essay.overallBand) : null,
      writingNote: essay ? "Task 2 essay (estimate)" : "Essay not evaluated yet",
    });
  }
  for (const c of checkpoints) {
    const m = c.mockExam;
    const t1 = m?.task1Submission?.evaluation ? Number(m.task1Submission.evaluation.overallBand) : null;
    const t2 = m?.task2Submission?.evaluation ? Number(m.task2Submission.evaluation.overallBand) : null;
    const band = mockWritingBand(t1, t2);
    columns.push({
      label: `Checkpoint ${c.number} (day ${c.number * 30})`,
      skills: await sessionScores(db, c.studySessionId),
      writingBand: band,
      writingNote: !m || m.status !== "SUBMITTED" ? "Mock exam not taken yet" : band === null ? "Mock exam waiting for evaluation" : "Mock exam, Task 1 + 2× Task 2 (estimate)",
    });
  }
  return columns;
}

export async function getCheckpointState(db: Db, student: StudentCtx, now = new Date()) {
  const [programme, open, all] = await Promise.all([
    getProgramme(db, student, now),
    db.checkpoint.findFirst({ where: { studentId: student.id, completedAt: null }, orderBy: { number: "desc" } }),
    db.checkpoint.findMany({ where: { studentId: student.id }, orderBy: { number: "asc" }, include: { mockExam: { select: { id: true, status: true } } } }),
  ]);
  return { programme, open, all };
}
