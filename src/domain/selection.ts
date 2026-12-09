export interface SelectableExercise {
  id: string;
  difficulty: number; // 1..5
  groupKey: string;
  patternKey: string;
}

export interface SelectionContext {
  count: number;
  /** Current proficiency estimate (null = not assessed → middle difficulty). */
  proficiency: number | null;
  /** exerciseId → last attempt time. */
  lastAttemptAt: Map<string, Date>;
  /** Pattern keys of the student's ACTIVE/IMPROVING mistakes. */
  activePatterns: Set<string>;
  now: Date;
  seed: string;
}

export const SELECTION_POLICY = {
  version: "selection-v1",
  recentWindowHours: 48,
  recentPenalty: 3,
  patternBonus: 2,
  difficultyWeight: 1,
} as const;

/** Small deterministic hash → [0,1) for reproducible tie-breaking. */
export function seededUnit(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

export function targetDifficulty(proficiency: number | null): number {
  return proficiency === null ? 3 : 1 + proficiency * 4;
}

/**
 * Choose up to `count` exercises: prefer items targeting active mistakes and near the student's
 * level, push recently seen items down, and take at most one item per groupKey until every group
 * has been used (avoids near-identical questions back-to-back).
 */
export function selectExercises<T extends SelectableExercise>(pool: T[], ctx: SelectionContext): T[] {
  const p = SELECTION_POLICY;
  const target = targetDifficulty(ctx.proficiency);
  const scored = pool.map((ex) => {
    const last = ctx.lastAttemptAt.get(ex.id);
    const recent = last && ctx.now.getTime() - last.getTime() < p.recentWindowHours * 3600_000;
    const score =
      (ctx.activePatterns.has(ex.patternKey) ? p.patternBonus : 0) -
      (recent ? p.recentPenalty : 0) -
      p.difficultyWeight * Math.abs(ex.difficulty - target) +
      seededUnit(`${ctx.seed}:${ex.id}`) * 0.5;
    return { ex, score };
  });
  scored.sort((a, b) => b.score - a.score || a.ex.id.localeCompare(b.ex.id));

  const chosen: T[] = [];
  const usedGroups = new Set<string>();
  for (const { ex } of scored) {
    if (chosen.length >= ctx.count) break;
    if (usedGroups.has(ex.groupKey)) continue;
    chosen.push(ex);
    usedGroups.add(ex.groupKey);
  }
  // Second pass: fill remaining slots if there are fewer groups than requested.
  for (const { ex } of scored) {
    if (chosen.length >= ctx.count) break;
    if (!chosen.includes(ex)) chosen.push(ex);
  }
  // Present in gently increasing difficulty.
  return chosen.sort((a, b) => a.difficulty - b.difficulty || a.id.localeCompare(b.id));
}
