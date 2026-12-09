import { addDays } from "./dates";

export type ReviewQuality = "AGAIN" | "DIFFICULT" | "GOOD" | "EASY";
export type VocabStatus = "NEW" | "LEARNING" | "REVIEW" | "RELEARNING";

export interface SrsState {
  status: VocabStatus;
  intervalDays: number;
  ease: number;
  consecutiveCorrect: number;
  lapses: number;
}

export interface SrsConfig {
  version: string;
  minEase: number;
  maxEase: number;
  maxIntervalDays: number;
  /** Intervals for the first successful recalls (GOOD). */
  learningSteps: [number, number];
  againEasePenalty: number;
  difficultEasePenalty: number;
  easyEaseBonus: number;
  difficultMultiplier: number;
  easyMultiplier: number;
}

export const SRS_CONFIG: SrsConfig = {
  version: "srs-v1",
  minEase: 1.3,
  maxEase: 3.0,
  maxIntervalDays: 180,
  learningSteps: [1, 3],
  againEasePenalty: 0.2,
  difficultEasePenalty: 0.15,
  easyEaseBonus: 0.15,
  difficultMultiplier: 1.2,
  easyMultiplier: 1.3,
};

export const INITIAL_SRS_STATE: SrsState = {
  status: "NEW",
  intervalDays: 0,
  ease: 2.5,
  consecutiveCorrect: 0,
  lapses: 0,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Deterministic SM-2-style scheduling. A wrong recall must be graded AGAIN by the caller;
 * self-rating (DIFFICULT/GOOD/EASY) is only allowed after a correct typed recall.
 */
export function scheduleReview(
  state: SrsState,
  quality: ReviewQuality,
  now: Date,
  config: SrsConfig = SRS_CONFIG,
): SrsState & { dueAt: Date } {
  let { ease, intervalDays, consecutiveCorrect, lapses } = state;
  let status: VocabStatus;

  if (quality === "AGAIN") {
    ease = clamp(ease - config.againEasePenalty, config.minEase, config.maxEase);
    lapses = state.status === "NEW" ? lapses : lapses + 1;
    consecutiveCorrect = 0;
    intervalDays = 1;
    status = state.status === "NEW" || state.status === "LEARNING" ? "LEARNING" : "RELEARNING";
  } else {
    consecutiveCorrect += 1;
    if (quality === "DIFFICULT") {
      ease = clamp(ease - config.difficultEasePenalty, config.minEase, config.maxEase);
    } else if (quality === "EASY") {
      ease = clamp(ease + config.easyEaseBonus, config.minEase, config.maxEase);
    }

    if (consecutiveCorrect <= config.learningSteps.length && state.status !== "REVIEW") {
      // Learning phase: fixed steps, EASY skips ahead one step, DIFFICULT stays on 1 day.
      const stepIndex = Math.min(
        config.learningSteps.length - 1,
        consecutiveCorrect - 1 + (quality === "EASY" ? 1 : 0),
      );
      intervalDays = quality === "DIFFICULT" ? 1 : config.learningSteps[stepIndex];
      const graduated = consecutiveCorrect >= config.learningSteps.length || quality === "EASY";
      status = graduated ? "REVIEW" : state.status === "RELEARNING" ? "RELEARNING" : "LEARNING";
    } else {
      const base = Math.max(1, intervalDays);
      const multiplier =
        quality === "DIFFICULT"
          ? config.difficultMultiplier
          : quality === "EASY"
            ? ease * config.easyMultiplier
            : ease;
      intervalDays = Math.max(base + (quality === "DIFFICULT" ? 0 : 1), base * multiplier);
      status = "REVIEW";
    }
  }

  intervalDays = round2(clamp(intervalDays, 1, config.maxIntervalDays));
  ease = round2(ease);
  return { status, intervalDays, ease, consecutiveCorrect, lapses, dueAt: addDays(now, intervalDays) };
}
