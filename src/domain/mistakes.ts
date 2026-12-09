export type MistakeStatus = "ACTIVE" | "IMPROVING" | "RESOLVED";

export const MISTAKE_POLICY = {
  version: "mistakes-v1",
  improvingStreak: 3,
  resolvedStreak: 6,
  /** Each previous occurrence adds this much weight to a recent occurrence (recurring > one-off). */
  recurrenceBonus: 0.25,
  maxRecurrenceWeight: 2,
} as const;

export interface MistakeProgress {
  occurrenceCount: number;
  correctStreak: number;
  status: MistakeStatus;
}

/** A new wrong answer for the pattern: count it and reset the recovery streak. */
export function recordOccurrence(prev: MistakeProgress | null): MistakeProgress {
  return {
    occurrenceCount: (prev?.occurrenceCount ?? 0) + 1,
    correctStreak: 0,
    status: "ACTIVE",
  };
}

/** A correct answer on an exercise targeting this pattern. */
export function recordCorrectOnPattern(prev: MistakeProgress): MistakeProgress {
  const correctStreak = prev.correctStreak + 1;
  const status: MistakeStatus =
    correctStreak >= MISTAKE_POLICY.resolvedStreak
      ? "RESOLVED"
      : correctStreak >= MISTAKE_POLICY.improvingStreak
        ? "IMPROVING"
        : prev.status === "RESOLVED"
          ? "RESOLVED"
          : prev.status;
  return { ...prev, correctStreak, status };
}

/** Weight of one recent occurrence of a pattern that has occurred `occurrenceCount` times in total. */
export function recurrenceWeight(occurrenceCount: number): number {
  return Math.min(
    MISTAKE_POLICY.maxRecurrenceWeight,
    1 + MISTAKE_POLICY.recurrenceBonus * Math.max(0, occurrenceCount - 1),
  );
}

/** Order mistakes for review: active before improving, then by count, then most recent. */
export function rankMistakes<T extends { status: MistakeStatus; occurrenceCount: number; lastSeenAt: Date }>(
  list: T[],
): T[] {
  const rank: Record<MistakeStatus, number> = { ACTIVE: 0, IMPROVING: 1, RESOLVED: 2 };
  return [...list].sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      b.occurrenceCount - a.occurrenceCount ||
      b.lastSeenAt.getTime() - a.lastSeenAt.getTime(),
  );
}
