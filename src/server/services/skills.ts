import { applyObservation, deriveMasteryState, type Observation } from "@/domain/mastery";
import type { DbOrTx } from "./types";

/** Fold one scored observation into the student's skill record and log history. */
export async function recordSkillObservation(
  db: DbOrTx,
  studentId: string,
  skillId: string,
  obs: Observation,
  at: Date,
) {
  const existing = await db.studentSkill.findUnique({ where: { studentId_skillId: { studentId, skillId } } });
  const next = applyObservation(
    existing
      ? {
          proficiency: existing.proficiency,
          evidenceCount: existing.evidenceCount,
          distinctDays: existing.distinctDays,
          lastPracticeDay: existing.lastPracticeDay,
          recentScores: existing.recentScores,
        }
      : { proficiency: null, evidenceCount: 0, distinctDays: 0, lastPracticeDay: null, recentScores: [] },
    obs,
  );
  const masteryState = deriveMasteryState(next);
  const data = { ...next, masteryState, lastPracticedAt: at };
  const row = await db.studentSkill.upsert({
    where: { studentId_skillId: { studentId, skillId } },
    create: { studentId, skillId, ...data },
    update: data,
  });
  await db.studentSkillHistory.create({
    data: { studentSkillId: row.id, proficiency: next.proficiency ?? 0, masteryState, recordedAt: at },
  });
  return row;
}

/** All skills joined with the student's state (NOT_ASSESSED rows are synthesised, never guessed). */
export async function getSkillProfile(db: DbOrTx, studentId: string) {
  const [skills, states] = await Promise.all([
    db.skill.findMany({ orderBy: { sortOrder: "asc" } }),
    db.studentSkill.findMany({ where: { studentId } }),
  ]);
  const byId = new Map(states.map((s) => [s.skillId, s]));
  return skills.map((skill) => {
    const s = byId.get(skill.id);
    return {
      skill,
      proficiency: s?.proficiency ?? null,
      evidenceCount: s?.evidenceCount ?? 0,
      distinctDays: s?.distinctDays ?? 0,
      recentScores: s?.recentScores ?? [],
      masteryState: s?.masteryState ?? ("NOT_ASSESSED" as const),
      lastPracticedAt: s?.lastPracticedAt ?? null,
    };
  });
}
