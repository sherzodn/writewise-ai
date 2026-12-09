/**
 * Language-mode recommendation (Phase 4). The app only suggests; the student switches (or not).
 * Based on performance in English-language practice, never on elapsed time alone, and support is
 * withdrawn one step at a time (bilingual → English-dominant → immersion), with a step back when
 * accuracy drops.
 */

export type LanguageMode = "BILINGUAL" | "ENGLISH_DOMINANT" | "IMMERSION";

export const LANGUAGE_POLICY = {
  version: "lang-v1",
  /** Give a mode at least this long before suggesting a further step. */
  minDaysInModeUp: 14,
  minDaysInModeDown: 7,
  /** "Not now" silences suggestions for this many days. */
  dismissDays: 7,
  up: {
    BILINGUAL: { minProgrammeDay: 14, minAttempts: 40, minAccuracy: 0.75 },
    ENGLISH_DOMINANT: { minProgrammeDay: 35, minAttempts: 60, minAccuracy: 0.8 },
  },
  down: { minAttempts: 20, maxAccuracy: 0.55 },
} as const;

export interface LanguageEvidence {
  mode: LanguageMode;
  programmeDay: number | null;
  daysInMode: number;
  /** Days since the last "Not now", or null. */
  daysSinceDismissed: number | null;
  /** Closed-practice attempts in the last 14 days and their accuracy. */
  recentAttempts: number;
  recentAccuracy: number | null;
}

export interface LanguageSuggestion {
  mode: LanguageMode;
  direction: "more_english" | "more_support";
  reason: string;
  reasonUz: string;
}

const NEXT: Record<LanguageMode, LanguageMode | null> = { BILINGUAL: "ENGLISH_DOMINANT", ENGLISH_DOMINANT: "IMMERSION", IMMERSION: null };
const PREV: Record<LanguageMode, LanguageMode | null> = { BILINGUAL: null, ENGLISH_DOMINANT: "BILINGUAL", IMMERSION: "ENGLISH_DOMINANT" };

export function recommendLanguageMode(e: LanguageEvidence): LanguageSuggestion | null {
  if (e.programmeDay === null || e.recentAccuracy === null) return null;
  if (e.daysSinceDismissed !== null && e.daysSinceDismissed < LANGUAGE_POLICY.dismissDays) return null;
  const acc = Math.round(e.recentAccuracy * 100);

  const prev = PREV[e.mode];
  if (
    prev &&
    e.daysInMode >= LANGUAGE_POLICY.minDaysInModeDown &&
    e.recentAttempts >= LANGUAGE_POLICY.down.minAttempts &&
    e.recentAccuracy < LANGUAGE_POLICY.down.maxAccuracy
  ) {
    return {
      mode: prev,
      direction: "more_support",
      reason: `Your practice accuracy over the last two weeks is ${acc}%. More Uzbek support for a while may help you understand the explanations fully.`,
      reasonUz: `So'nggi ikki haftadagi aniqligingiz ${acc}%. Bir muddat ko'proq o'zbekcha yordam tushuntirishlarni to'liq tushunishga yordam berishi mumkin.`,
    };
  }

  const next = NEXT[e.mode];
  if (!next || e.mode === "IMMERSION") return null;
  const rule = LANGUAGE_POLICY.up[e.mode];
  if (
    e.daysInMode >= LANGUAGE_POLICY.minDaysInModeUp &&
    e.programmeDay >= rule.minProgrammeDay &&
    e.recentAttempts >= rule.minAttempts &&
    e.recentAccuracy >= rule.minAccuracy
  ) {
    return {
      mode: next,
      direction: "more_english",
      reason:
        next === "ENGLISH_DOMINANT"
          ? `You answered ${acc}% of ${e.recentAttempts} recent exercises correctly. Try English-dominant mode: explanations in English, with Uzbek one click away.`
          : `You answered ${acc}% of ${e.recentAttempts} recent exercises correctly in English-dominant mode. You could try English immersion, as in the real exam.`,
      reasonUz:
        next === "ENGLISH_DOMINANT"
          ? `So'nggi ${e.recentAttempts} ta mashqning ${acc}% ini to'g'ri bajardingiz. English-dominant rejimini sinab ko'ring: tushuntirishlar inglizcha, o'zbekchasi esa bir bosishda.`
          : `English-dominant rejimida so'nggi ${e.recentAttempts} ta mashqning ${acc}% ini to'g'ri bajardingiz. Haqiqiy imtihondagidek to'liq inglizcha rejimni sinab ko'rishingiz mumkin.`,
    };
  }
  return null;
}
