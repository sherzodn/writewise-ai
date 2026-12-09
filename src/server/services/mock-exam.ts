import type { Db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { mockWritingBand, PROGRAMME } from "@/domain/curriculum";
import { Task1VisualSchema, type Task1Visual } from "@/domain/task1-visual";
import { countWords, MAX_WRITING_CHARS } from "./writing";
import { ServiceError, type StudentCtx } from "./types";

/**
 * Timed mock exam (Phase 4): one Task 1 and one full Task 2 in a single 60-minute window, as in the
 * IELTS Academic Writing test. The deadline is set on the server; a late submission is accepted but its
 * overtime is recorded and shown. Each task becomes a WritingSubmission (context MOCK) and is evaluated
 * with the normal examiner (API or manual mode). The combined band is an estimate: (T1 + 2 × T2) / 3.
 */
export const MOCK_POLICY = {
  minutes: PROGRAMME.mockMinutes,
  /** Minimum words per task so the examiner has something to judge. */
  minWordsPerTask: 20,
  /** An unsubmitted mock older than this is abandoned; a new one can be started. */
  abandonAfterMs: 6 * 60 * 60_000,
  /** Submissions this close to the deadline count as "time is up". */
  deadlineToleranceMs: 15_000,
} as const;

export interface MockPromptDTO {
  id: string;
  taskType: "TASK1" | "TASK2";
  prompt: string;
  instructions: string;
  minWords: number;
  suggestedMinutes: number;
  visual: Task1Visual | null;
}

async function leastUsedPrompt(db: Db, studentId: string, where: Prisma.WritingPromptWhereInput) {
  const [prompts, used] = await Promise.all([
    db.writingPrompt.findMany({ where: { isDiagnostic: false, ...where }, orderBy: { id: "asc" } }),
    db.writingSubmission.groupBy({ by: ["promptId"], where: { studentId }, _count: { _all: true }, _max: { createdAt: true } }),
  ]);
  if (!prompts.length) throw new ServiceError("NOT_FOUND", "No prompts available for a mock exam — run the seed");
  const stat = new Map(used.map((u) => [u.promptId, { n: u._count._all, last: u._max.createdAt?.getTime() ?? 0 }]));
  return prompts.sort((a, b) => {
    const sa = stat.get(a.id) ?? { n: 0, last: 0 };
    const sb = stat.get(b.id) ?? { n: 0, last: 0 };
    return sa.n - sb.n || sa.last - sb.last || a.id.localeCompare(b.id);
  })[0];
}

/** Start a mock exam, or return the one in progress. A checkpoint waiting for its mock gets this one linked. */
export async function startMockExam(db: Db, student: StudentCtx, input: { planItemId?: string } = {}, now = new Date()) {
  const open = await db.mockExam.findFirst({ where: { studentId: student.id, status: "IN_PROGRESS" }, orderBy: { startedAt: "desc" } });
  if (open && now.getTime() - open.startedAt.getTime() < MOCK_POLICY.abandonAfterMs) return open;

  if (input.planItemId) {
    const item = await db.dailyPlanItem.findFirst({ where: { id: input.planItemId, plan: { studentId: student.id }, activity: "MOCK_EXAM" } });
    if (!item) throw new ServiceError("NOT_FOUND", "Plan item not found");
  }
  const [t1, t2] = await Promise.all([
    leastUsedPrompt(db, student.id, { taskType: "TASK1" }),
    leastUsedPrompt(db, student.id, { taskType: "TASK2", mockOnly: true }),
  ]);
  // The latest checkpoint without a submitted mock gets this one (an abandoned mock is replaced).
  const checkpoint = await db.checkpoint.findFirst({
    where: { studentId: student.id, OR: [{ mockExamId: null }, { mockExam: { status: "IN_PROGRESS" } }] },
    orderBy: { number: "desc" },
  });

  return db.$transaction(async (tx) => {
    const mock = await tx.mockExam.create({
      data: {
        studentId: student.id,
        task1PromptId: t1.id,
        task2PromptId: t2.id,
        dailyPlanItemId: input.planItemId ?? null,
        startedAt: now,
        deadlineAt: new Date(now.getTime() + MOCK_POLICY.minutes * 60_000),
      },
    });
    if (checkpoint) await tx.checkpoint.update({ where: { id: checkpoint.id }, data: { mockExamId: mock.id } });
    return mock;
  });
}

function toPromptDTO(p: { id: string; taskType: "TASK1" | "TASK2"; prompt: string; instructions: string; minWords: number; timeMinutes: number; visual: unknown }): MockPromptDTO {
  const parsed = p.visual ? Task1VisualSchema.safeParse(p.visual) : null;
  return {
    id: p.id,
    taskType: p.taskType,
    prompt: p.prompt,
    instructions: p.instructions,
    minWords: p.minWords,
    suggestedMinutes: p.taskType === "TASK1" ? 20 : 40,
    visual: parsed?.success ? parsed.data : null,
  };
}

const bandOf = (sub: { evaluation: { overallBand: unknown } | null } | null) =>
  sub?.evaluation ? Number(sub.evaluation.overallBand) : null;

export async function getMockExamView(db: Db, student: StudentCtx, mockId: string) {
  const mock = await db.mockExam.findFirst({
    where: { id: mockId, studentId: student.id },
    include: {
      task1Submission: { include: { evaluation: { select: { overallBand: true, provider: true } } } },
      task2Submission: { include: { evaluation: { select: { overallBand: true, provider: true } } } },
      checkpoint: { select: { number: true } },
    },
  });
  if (!mock) throw new ServiceError("NOT_FOUND", "Mock exam not found");
  const prompts = await db.writingPrompt.findMany({ where: { id: { in: [mock.task1PromptId, mock.task2PromptId] } } });
  const byId = new Map(prompts.map((p) => [p.id, toPromptDTO(p)]));
  const t1 = bandOf(mock.task1Submission);
  const t2 = bandOf(mock.task2Submission);
  return {
    id: mock.id,
    status: mock.status,
    startedAt: mock.startedAt,
    deadlineAt: mock.deadlineAt,
    submittedAt: mock.submittedAt,
    overtimeSec: mock.overtimeSec,
    checkpointNumber: mock.checkpoint?.number ?? null,
    task1: { prompt: byId.get(mock.task1PromptId)!, submission: mock.task1Submission, band: t1 },
    task2: { prompt: byId.get(mock.task2PromptId)!, submission: mock.task2Submission, band: t2 },
    estimatedBand: mockWritingBand(t1, t2),
  };
}

export type MockExamView = Awaited<ReturnType<typeof getMockExamView>>;

/** Submit both tasks. Late submissions are accepted with their overtime recorded (the UI submits at 0:00). */
export async function submitMockExam(
  db: Db,
  student: StudentCtx,
  input: { mockId: string; task1: string; task2: string; task1Sec?: number; task2Sec?: number },
  now = new Date(),
) {
  const mock = await db.mockExam.findFirst({ where: { id: input.mockId, studentId: student.id } });
  if (!mock) throw new ServiceError("NOT_FOUND", "Mock exam not found");
  if (mock.status !== "IN_PROGRESS") throw new ServiceError("CONFLICT", "This mock exam has already been submitted.");

  const texts = { TASK1: input.task1.trim(), TASK2: input.task2.trim() };
  // Before time is up each task needs a minimum; when time is up anything written is accepted, as in the exam.
  const timeUp = now.getTime() >= mock.deadlineAt.getTime() - MOCK_POLICY.deadlineToleranceMs;
  for (const [task, text] of Object.entries(texts)) {
    const label = task === "TASK1" ? "Task 1" : "Task 2";
    if (text.length > MAX_WRITING_CHARS) throw new ServiceError("INVALID", `${label} is too long.`);
    if (countWords(text) < (timeUp ? 1 : MOCK_POLICY.minWordsPerTask))
      throw new ServiceError("INVALID", timeUp ? `${label} is empty.` : `Write at least ${MOCK_POLICY.minWordsPerTask} words for ${label} before submitting early.`);
  }
  const prompts = await db.writingPrompt.findMany({ where: { id: { in: [mock.task1PromptId, mock.task2PromptId] } } });
  const p1 = prompts.find((p) => p.id === mock.task1PromptId)!;
  const p2 = prompts.find((p) => p.id === mock.task2PromptId)!;
  const overtimeSec = Math.max(0, Math.round((now.getTime() - mock.deadlineAt.getTime()) / 1000));
  const elapsed = Math.round((now.getTime() - mock.startedAt.getTime()) / 1000);
  const secs = (v: number | undefined, fallback: number) => (v !== undefined && v >= 0 && v <= elapsed + 60 ? Math.round(v) : fallback);

  return db.$transaction(async (tx) => {
    // Claim first: a double submit cannot create two pairs of submissions.
    const claimed = await tx.mockExam.updateMany({
      where: { id: mock.id, status: "IN_PROGRESS" },
      data: { status: "SUBMITTED", submittedAt: now, overtimeSec },
    });
    if (claimed.count === 0) throw new ServiceError("CONFLICT", "This mock exam has already been submitted.");
    const create = (p: typeof p1, text: string, sec: number) =>
      tx.writingSubmission.create({
        data: {
          studentId: student.id,
          promptId: p.id,
          promptSnapshot: p.prompt,
          visualSnapshot: (p.visual ?? undefined) as Prisma.InputJsonValue | undefined,
          taskType: p.taskType,
          context: "MOCK",
          response: text,
          wordCount: countWords(text),
          timeSpentSec: sec,
          createdAt: now,
        },
      });
    const s1 = await create(p1, texts.TASK1, secs(input.task1Sec, Math.round(elapsed / 3)));
    const s2 = await create(p2, texts.TASK2, secs(input.task2Sec, elapsed - Math.round(elapsed / 3)));
    await tx.mockExam.update({ where: { id: mock.id }, data: { task1SubmissionId: s1.id, task2SubmissionId: s2.id } });
    if (mock.dailyPlanItemId) {
      await tx.dailyPlanItem.updateMany({ where: { id: mock.dailyPlanItemId, status: { not: "DONE" } }, data: { status: "DONE", completedAt: now } });
    }
    return { id: mock.id, task1SubmissionId: s1.id, task2SubmissionId: s2.id, overtimeSec };
  });
}

export async function listMockExams(db: Db, studentId: string, take = 10) {
  const mocks = await db.mockExam.findMany({
    where: { studentId },
    orderBy: { startedAt: "desc" },
    take,
    include: {
      task1Submission: { include: { evaluation: { select: { overallBand: true } } } },
      task2Submission: { include: { evaluation: { select: { overallBand: true } } } },
      checkpoint: { select: { number: true } },
    },
  });
  return mocks.map((m) => {
    const t1 = bandOf(m.task1Submission);
    const t2 = bandOf(m.task2Submission);
    return {
      id: m.id,
      status: m.status,
      startedAt: m.startedAt,
      submittedAt: m.submittedAt,
      overtimeSec: m.overtimeSec,
      checkpointNumber: m.checkpoint?.number ?? null,
      task1Band: t1,
      task2Band: t2,
      estimatedBand: mockWritingBand(t1, t2),
    };
  });
}
