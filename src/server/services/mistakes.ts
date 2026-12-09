import { rankMistakes, recordCorrectOnPattern, recordOccurrence } from "@/domain/mistakes";
import type { Db } from "@/server/db";
import type { DbOrTx } from "./types";
import type { MistakeCategory } from "@/generated/prisma/client";

export interface MistakeSource {
  patternKey: string;
  category: MistakeCategory;
  subcategory: string;
  title: string;
  explanation: string;
  explanationUz: string;
  skillId: string | null;
  severity?: number;
}

/** Merge a wrong answer into the student's recurring pattern, preserving the individual occurrence. */
export async function recordMistake(
  db: DbOrTx,
  studentId: string,
  src: MistakeSource,
  occurrence: { exerciseAttemptId?: string; writingSubmissionId?: string; openTaskAttemptId?: string; originalText: string; correctedText: string },
  at: Date,
) {
  const existing = await db.mistake.findUnique({
    where: { studentId_patternKey: { studentId, patternKey: src.patternKey } },
  });
  const progress = recordOccurrence(existing);
  const mistake = await db.mistake.upsert({
    where: { studentId_patternKey: { studentId, patternKey: src.patternKey } },
    create: {
      studentId,
      patternKey: src.patternKey,
      category: src.category,
      subcategory: src.subcategory,
      title: src.title,
      explanation: src.explanation,
      explanationUz: src.explanationUz,
      skillId: src.skillId,
      severity: src.severity ?? 2,
      ...progress,
      firstSeenAt: at,
      lastSeenAt: at,
    },
    update: { ...progress, lastSeenAt: at },
  });
  await db.mistakeOccurrence.create({
    data: {
      mistakeId: mistake.id,
      exerciseAttemptId: occurrence.exerciseAttemptId,
      writingSubmissionId: occurrence.writingSubmissionId,
      openTaskAttemptId: occurrence.openTaskAttemptId,
      originalText: occurrence.originalText,
      correctedText: occurrence.correctedText,
      occurredAt: at,
    },
  });
  return mistake;
}

/** A correct answer on the same pattern moves an existing mistake towards IMPROVING/RESOLVED. */
export async function recordPatternSuccess(db: DbOrTx, studentId: string, patternKey: string) {
  const existing = await db.mistake.findUnique({ where: { studentId_patternKey: { studentId, patternKey } } });
  if (!existing) return null;
  const next = recordCorrectOnPattern(existing);
  return db.mistake.update({
    where: { id: existing.id },
    data: { correctStreak: next.correctStreak, status: next.status },
  });
}

export async function listMistakes(db: Db, studentId: string) {
  const rows = await db.mistake.findMany({
    where: { studentId },
    include: {
      skill: { select: { name: true, nameUz: true } },
      occurrences: { orderBy: { occurredAt: "desc" }, take: 5 },
    },
  });
  return rankMistakes(rows);
}

export async function getActivePatterns(db: DbOrTx, studentId: string): Promise<Set<string>> {
  const rows = await db.mistake.findMany({
    where: { studentId, status: { in: ["ACTIVE", "IMPROVING"] } },
    select: { patternKey: true },
  });
  return new Set(rows.map((r) => r.patternKey));
}

/** Which mistakes can start a targeted practice session (writing-only patterns may have no exercises). */
export async function practiceAvailability(db: DbOrTx) {
  const rows = await db.exercise.findMany({
    where: { isDiagnostic: false },
    distinct: ["patternKey"],
    select: { patternKey: true, skillId: true },
  });
  const patterns = new Set(rows.map((r) => r.patternKey));
  const skills = new Set(rows.map((r) => r.skillId));
  return (m: { patternKey: string; skillId: string | null }) => patterns.has(m.patternKey) || (m.skillId !== null && skills.has(m.skillId));
}
