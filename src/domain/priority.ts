import { recentMean } from "./mastery";
import { daysBetween } from "./dates";

export interface PriorityWeights {
  errorFrequency: number;
  recentWeakness: number;
  ieltsImportance: number;
  reviewDue: number;
  prerequisite: number;
}

export interface PriorityPolicy {
  version: string;
  weights: PriorityWeights;
  /** Pseudo-attempts added to the denominator so small samples don't spike the error rate. */
  errorRatePrior: number;
  /** Days without practice after which reviewDue saturates at 1. */
  reviewSaturationDays: number;
  /** Neutral value for a skill with no evidence: never infer weakness/strength from missing data. */
  unassessedWeakness: number;
}

export const PRIORITY_POLICY: PriorityPolicy = {
  version: "priority-v1",
  weights: { errorFrequency: 0.35, recentWeakness: 0.25, ieltsImportance: 0.2, reviewDue: 0.1, prerequisite: 0.1 },
  errorRatePrior: 3,
  reviewSaturationDays: 7,
  unassessedWeakness: 0.5,
};

export interface SkillPriorityInput {
  skillCode: string;
  skillName: string;
  skillNameUz: string;
  ieltsImportance: number; // 0..1 content constant
  prerequisiteWeight: number; // 0..1 content constant
  recentScores: number[];
  evidenceCount: number;
  lastPracticedAt: Date | null;
  /** Recurrence-weighted mistake occurrences in the last 14 days. */
  weightedRecentMistakes: number;
  /** Exercise attempts in the last 14 days. */
  recentAttempts: number;
}

export type PriorityFactors = PriorityWeights;

export interface SkillPriority {
  skillCode: string;
  score: number;
  factors: PriorityFactors;
  reason: string;
  reasonUz: string;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function validateWeights(w: PriorityWeights): void {
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  if (Object.values(w).some((v) => v < 0) || Math.abs(sum - 1) > 1e-9) {
    throw new Error(`Priority weights must be non-negative and sum to 1 (got ${sum})`);
  }
}

export function computeFactors(input: SkillPriorityInput, now: Date, policy = PRIORITY_POLICY): PriorityFactors {
  const errorFrequency = clamp01(input.weightedRecentMistakes / (input.recentAttempts + policy.errorRatePrior));
  const mean = recentMean(input.recentScores);
  const recentWeakness = input.evidenceCount === 0 || mean === null ? policy.unassessedWeakness : clamp01(1 - mean);
  const reviewDue =
    input.lastPracticedAt === null
      ? 1
      : clamp01(daysBetween(input.lastPracticedAt, now) / policy.reviewSaturationDays);
  return {
    errorFrequency,
    recentWeakness,
    ieltsImportance: clamp01(input.ieltsImportance),
    reviewDue,
    prerequisite: clamp01(input.prerequisiteWeight),
  };
}

export function computePriority(input: SkillPriorityInput, now: Date, policy = PRIORITY_POLICY): SkillPriority {
  validateWeights(policy.weights);
  const factors = computeFactors(input, now, policy);
  const w = policy.weights;
  const score =
    w.errorFrequency * factors.errorFrequency +
    w.recentWeakness * factors.recentWeakness +
    w.ieltsImportance * factors.ieltsImportance +
    w.reviewDue * factors.reviewDue +
    w.prerequisite * factors.prerequisite;
  const { reason, reasonUz } = explain(input, factors, policy);
  return { skillCode: input.skillCode, score: Math.round(score * 1000) / 1000, factors, reason, reasonUz };
}

function explain(input: SkillPriorityInput, f: PriorityFactors, policy: PriorityPolicy) {
  const w = policy.weights;
  const n = input.skillName;
  const nUz = input.skillNameUz;
  if (input.evidenceCount === 0) {
    return {
      reason: `${n} has not been assessed yet, so today's practice will also measure your starting level.`,
      reasonUz: `${nUz} hali baholanmagan — bugungi mashq boshlang'ich darajangizni ham aniqlaydi.`,
    };
  }
  const contributions: [keyof PriorityFactors, number][] = (Object.keys(w) as (keyof PriorityFactors)[]).map((k) => [
    k,
    w[k] * f[k],
  ]);
  contributions.sort((a, b) => b[1] - a[1]);
  const top = contributions[0][0];
  const mean = recentMean(input.recentScores);
  const pct = mean === null ? "" : `${Math.round(mean * 100)}%`;

  switch (top) {
    case "errorFrequency":
      return {
        reason: `${n} is scheduled because this mistake pattern has appeared repeatedly in your recent work.`,
        reasonUz: `${nUz} rejalashtirildi, chunki bu xato so'nggi ishlaringizda bir necha marta takrorlandi.`,
      };
    case "recentWeakness":
      return {
        reason: `${n} is scheduled because your recent accuracy here is ${pct}, below your target.`,
        reasonUz: `${nUz} rejalashtirildi, chunki so'nggi natijangiz ${pct} — maqsaddan past.`,
      };
    case "reviewDue":
      return {
        reason: `${n} is due for review so that it stays fresh.`,
        reasonUz: `${nUz} esdan chiqmasligi uchun takrorlash vaqti keldi.`,
      };
    case "prerequisite":
      return {
        reason: `${n} is a foundation for later writing skills.`,
        reasonUz: `${nUz} keyingi yozish ko'nikmalari uchun asos bo'ladi.`,
      };
    default:
      return {
        reason: `${n} has a high impact on IELTS Writing scores.`,
        reasonUz: `${nUz} IELTS Writing balliga katta ta'sir qiladi.`,
      };
  }
}

/** Sort descending by score; ties broken by skill code for determinism. */
export function rankPriorities(items: SkillPriority[]): SkillPriority[] {
  return [...items].sort((a, b) => b.score - a.score || a.skillCode.localeCompare(b.skillCode));
}
