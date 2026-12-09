export type MasteryState =
  | "NOT_ASSESSED"
  | "BEGINNER"
  | "DEVELOPING"
  | "COMPETENT"
  | "STRONG"
  | "MASTERED";

export const MASTERY_ORDER: MasteryState[] = [
  "NOT_ASSESSED",
  "BEGINNER",
  "DEVELOPING",
  "COMPETENT",
  "STRONG",
  "MASTERED",
];

export interface SkillEvidence {
  proficiency: number | null;
  evidenceCount: number;
  distinctDays: number;
  lastPracticeDay: string | null;
  recentScores: number[];
}

export const EMPTY_EVIDENCE: SkillEvidence = {
  proficiency: null,
  evidenceCount: 0,
  distinctDays: 0,
  lastPracticeDay: null,
  recentScores: [],
};

export const MASTERY_CONFIG = {
  version: "mastery-v1",
  alpha: 0.25,
  /** Below this many observations, use a plain mean (more stable than EWMA). */
  warmupObservations: 4,
  recentWindow: 10,
  thresholds: { beginner: 0.4, developing: 0.6, competent: 0.75, strong: 0.9 },
  /** Fewer observations than this → state capped at DEVELOPING (provisional). */
  provisionalEvidence: 5,
  mastered: { minEvidence: 15, minDistinctDays: 3, lastN: 5, minRecentMean: 0.85 },
} as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export interface Observation {
  /** 0..1 */
  score: number;
  /** 1..5 */
  difficulty: number;
  /** Local YYYY-MM-DD of the attempt. */
  day: string;
}

/** Fold one observation into a skill's evidence. Pure. */
export function applyObservation(prev: SkillEvidence, obs: Observation): SkillEvidence {
  const score = clamp01(obs.score);
  const d = Math.min(5, Math.max(1, Math.round(obs.difficulty)));
  let proficiency: number;

  if (prev.proficiency === null || prev.evidenceCount === 0) {
    proficiency = score;
  } else if (prev.evidenceCount < MASTERY_CONFIG.warmupObservations) {
    proficiency = (prev.proficiency * prev.evidenceCount + score) / (prev.evidenceCount + 1);
  } else {
    // Hard items answered correctly move the estimate up a little more;
    // easy items answered wrongly move it down a little more.
    const tilt = score >= 0.5 ? 0.1 * (d - 3) : 0.1 * (3 - d);
    const alpha = MASTERY_CONFIG.alpha * (1 + tilt);
    proficiency = prev.proficiency + alpha * (score - prev.proficiency);
  }

  const recentScores = [...prev.recentScores, score].slice(-MASTERY_CONFIG.recentWindow);
  const newDay = prev.lastPracticeDay !== obs.day;

  return {
    proficiency: Math.round(clamp01(proficiency) * 1000) / 1000,
    evidenceCount: prev.evidenceCount + 1,
    distinctDays: prev.distinctDays + (newDay ? 1 : 0),
    lastPracticeDay: obs.day,
    recentScores,
  };
}

export function deriveMasteryState(e: SkillEvidence): MasteryState {
  if (e.evidenceCount === 0 || e.proficiency === null) return "NOT_ASSESSED";
  const t = MASTERY_CONFIG.thresholds;
  const p = e.proficiency;

  let state: MasteryState =
    p < t.beginner ? "BEGINNER" : p < t.developing ? "DEVELOPING" : p < t.competent ? "COMPETENT" : p < t.strong ? "STRONG" : "MASTERED";

  if (state === "MASTERED") {
    const m = MASTERY_CONFIG.mastered;
    const lastN = e.recentScores.slice(-m.lastN);
    const recentMean = lastN.length ? lastN.reduce((a, b) => a + b, 0) / lastN.length : 0;
    const eligible =
      e.evidenceCount >= m.minEvidence &&
      e.distinctDays >= m.minDistinctDays &&
      lastN.length >= m.lastN &&
      recentMean >= m.minRecentMean;
    if (!eligible) state = "STRONG";
  }

  if (e.evidenceCount < MASTERY_CONFIG.provisionalEvidence && MASTERY_ORDER.indexOf(state) > MASTERY_ORDER.indexOf("DEVELOPING")) {
    state = "DEVELOPING";
  }
  return state;
}

/** True while the estimate rests on too little evidence to be trusted. */
export function isProvisional(e: SkillEvidence): boolean {
  return e.evidenceCount > 0 && e.evidenceCount < MASTERY_CONFIG.provisionalEvidence;
}

export function recentMean(scores: number[], n = 5): number | null {
  const s = scores.slice(-n);
  return s.length ? s.reduce((a, b) => a + b, 0) / s.length : null;
}
