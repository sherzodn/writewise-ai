import type { Db } from "@/server/db";
import type { StudentProfile } from "@/generated/prisma/client";
import { addDays, daysBetween } from "@/domain/dates";
import { recommendLanguageMode, type LanguageSuggestion } from "@/domain/language-mode";
import { getProgramme } from "./programme";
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
  now = new Date(),
) {
  const current = await db.studentProfile.findUniqueOrThrow({ where: { id: studentId }, select: { languageMode: true } });
  return db.studentProfile.update({
    where: { id: studentId },
    data: {
      languageMode: input.languageMode,
      dailyMinutes: input.dailyMinutes,
      onboardedAt: now,
      ...(current.languageMode !== input.languageMode ? { languageModeChangedAt: now } : {}),
    },
  });
}

/** Switch only the language mode (from a suggestion card). */
export async function setLanguageMode(db: Db, studentId: string, mode: StudentProfile["languageMode"], now = new Date()) {
  const current = await db.studentProfile.findUniqueOrThrow({ where: { id: studentId }, select: { languageMode: true } });
  if (current.languageMode === mode) return;
  await db.studentProfile.update({ where: { id: studentId }, data: { languageMode: mode, languageModeChangedAt: now } });
}

export async function dismissLanguageSuggestion(db: Db, studentId: string, now = new Date()) {
  await db.studentProfile.update({ where: { id: studentId }, data: { languageSuggestionDismissedAt: now } });
}

/** A suggestion to change the language mode, or null. Never applied automatically. */
export async function languageSuggestion(db: Db, student: StudentCtx, now = new Date()): Promise<LanguageSuggestion | null> {
  const [profile, programme, attempts] = await Promise.all([
    db.studentProfile.findUniqueOrThrow({ where: { id: student.id }, select: { languageModeChangedAt: true, languageSuggestionDismissedAt: true, createdAt: true } }),
    getProgramme(db, student, now),
    db.exerciseAttempt.findMany({ where: { studentId: student.id, createdAt: { gte: addDays(now, -14) } }, select: { isCorrect: true } }),
  ]);
  const since = profile.languageModeChangedAt ?? student.diagnosticCompletedAt ?? profile.createdAt;
  return recommendLanguageMode({
    mode: student.languageMode,
    programmeDay: programme?.day ?? null,
    daysInMode: Math.floor(daysBetween(since, now)),
    daysSinceDismissed: profile.languageSuggestionDismissedAt ? Math.floor(daysBetween(profile.languageSuggestionDismissedAt, now)) : null,
    recentAttempts: attempts.length,
    recentAccuracy: attempts.length ? attempts.filter((a) => a.isCorrect).length / attempts.length : null,
  });
}
