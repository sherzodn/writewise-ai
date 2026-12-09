import type { Db } from "@/server/db";
import type { StudentProfile } from "@/generated/prisma/client";
import type { StudentCtx } from "./types";

export function toStudentCtx(p: StudentProfile): StudentCtx {
  return {
    id: p.id,
    timezone: p.timezone,
    languageMode: p.languageMode,
    dailyMinutes: p.dailyMinutes,
    diagnosticCompletedAt: p.diagnosticCompletedAt,
  };
}

export async function updatePreferences(
  db: Db,
  studentId: string,
  input: { languageMode: StudentProfile["languageMode"]; dailyMinutes: number },
) {
  return db.studentProfile.update({
    where: { id: studentId },
    data: { languageMode: input.languageMode, dailyMinutes: input.dailyMinutes, onboardedAt: new Date() },
  });
}
