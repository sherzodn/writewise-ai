import type { Db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { ServiceError, type StudentCtx } from "./types";

export const MAX_WRITING_CHARS = 8000;

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;
}

/**
 * The practice prompt the student has used least (then this week's preferred question types, then the
 * other task type, then oldest use), for variety. Mock-exam prompts are kept for mock exams.
 */
export async function pickPracticePrompt(
  db: Db,
  studentId: string,
  taskType?: "TASK1" | "TASK2",
  prefer?: { taskType: "TASK1" | "TASK2" | null; questionTypes: string[] },
) {
  const type = taskType ?? prefer?.taskType ?? undefined;
  const preferred = taskType ? [] : (prefer?.questionTypes ?? []);
  const rank = (q: string) => (preferred.includes(q) ? preferred.indexOf(q) : preferred.length);
  const [prompts, subs] = await Promise.all([
    db.writingPrompt.findMany({ where: { isDiagnostic: false, mockOnly: false, ...(type ? { taskType: type } : {}) }, orderBy: { id: "asc" } }),
    db.writingSubmission.findMany({ where: { studentId }, select: { promptId: true, createdAt: true, taskType: true }, orderBy: { createdAt: "desc" } }),
  ]);
  // Alternate Task 1 and Task 2 when use counts tie.
  const lastType = subs[0]?.taskType ?? null;
  if (!prompts.length) throw new ServiceError("NOT_FOUND", "No writing prompts available");
  const stats = new Map<string, { n: number; last: number }>();
  for (const s of subs) {
    const st = stats.get(s.promptId) ?? { n: 0, last: 0 };
    st.n += 1;
    st.last = Math.max(st.last, s.createdAt.getTime());
    stats.set(s.promptId, st);
  }
  return [...prompts].sort((a, b) => {
    const sa = stats.get(a.id) ?? { n: 0, last: 0 };
    const sb = stats.get(b.id) ?? { n: 0, last: 0 };
    const sameType = (p: (typeof prompts)[number]) => (p.taskType === lastType ? 1 : 0);
    return sa.n - sb.n || rank(a.questionType) - rank(b.questionType) || sameType(a) - sameType(b) || sa.last - sb.last || a.id.localeCompare(b.id);
  })[0];
}

export async function submitPracticeWriting(
  db: Db,
  student: StudentCtx,
  input: { promptId: string; response: string; timeSpentSec?: number; planItemId?: string },
  now = new Date(),
) {
  const prompt = await db.writingPrompt.findUnique({ where: { id: input.promptId } });
  if (!prompt || prompt.isDiagnostic || prompt.mockOnly) throw new ServiceError("NOT_FOUND", "Prompt not found");
  const wordCount = countWords(input.response);
  if (wordCount < 20) throw new ServiceError("INVALID", "Write at least 20 words before submitting");
  if (input.response.length > MAX_WRITING_CHARS) throw new ServiceError("INVALID", "Text is too long");

  return db.$transaction(async (tx) => {
    if (input.planItemId) {
      const item = await tx.dailyPlanItem.findFirst({
        where: { id: input.planItemId, plan: { studentId: student.id }, activity: "WRITING" },
      });
      if (!item) throw new ServiceError("NOT_FOUND", "Plan item not found");
      await tx.dailyPlanItem.update({ where: { id: item.id }, data: { status: "DONE", completedAt: now } });
    }
    return tx.writingSubmission.create({
      data: {
        studentId: student.id,
        promptId: prompt.id,
        promptSnapshot: prompt.prompt,
        visualSnapshot: (prompt.visual ?? undefined) as Prisma.InputJsonValue | undefined,
        taskType: prompt.taskType,
        context: "PRACTICE",
        response: input.response,
        wordCount,
        timeSpentSec: input.timeSpentSec,
        createdAt: now,
      },
    });
  });
}

export async function listSubmissions(db: Db, studentId: string) {
  return db.writingSubmission.findMany({
    where: { studentId },
    orderBy: { createdAt: "desc" },
    take: 20,
    include: { evaluation: { select: { overallBand: true } } },
  });
}
