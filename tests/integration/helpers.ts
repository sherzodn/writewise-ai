import "dotenv/config";
import { randomUUID } from "node:crypto";
import { createPrismaClient, type Db } from "../../src/server/db";
import { ensureStudent } from "../../src/server/services/content-sync";
import { toStudentCtx } from "../../src/server/services/profile";
import type { StudentCtx } from "../../src/server/services/types";

let client: Db | null = null;
export function testDb(): Db {
  if (!client) client = createPrismaClient(process.env.TEST_DATABASE_URL!);
  return client;
}

export async function newStudent(overrides: Partial<StudentCtx> = {}): Promise<StudentCtx> {
  const profile = await ensureStudent(testDb(), {
    email: `student-${randomUUID()}@test.local`,
    password: "test-password-123",
    displayName: "Test Student",
  });
  return { ...toStudentCtx(profile), ...overrides };
}

/** Answer an exercise correctly or wrongly using its stored key (test-only helper). */
export async function responseFor(exerciseId: string, correct: boolean) {
  const ex = await testDb().exercise.findUniqueOrThrow({ where: { id: exerciseId } });
  const key = ex.answer as { correctIndex?: number; accepted?: string[] };
  if (ex.type === "MULTIPLE_CHOICE") {
    const n = (ex.options as string[]).length;
    return { choiceIndex: correct ? key.correctIndex! : (key.correctIndex! + 1) % n };
  }
  return { text: correct ? key.accepted![0] : "definitely wrong answer" };
}
