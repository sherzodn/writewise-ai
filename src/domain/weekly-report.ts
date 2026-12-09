/**
 * Weekly report (Phase 4): deterministic summary of one programme week from stored evidence, with
 * 2–3 concrete recommendations in English and Uzbek. No AI call: every statement is traceable to data.
 * Percentages are practice accuracy, never IELTS bands; bands appear only as AI estimates from evaluations.
 */

export const REPORT_POLICY = {
  version: "report-v1",
  maxRecommendations: 3,
  lowCompletion: 0.6,
  recurringMistakeMin: 3,
  weakSkill: 0.6,
  notableChange: 0.05,
  lowRecall: 0.7,
  minReviewsForRecall: 20,
  /** A skill is called weak only with at least this many answers in the week. */
  minEvidenceForWeak: 3,
  /** Rates from fewer items than this are shown as "too few" instead of a percentage. */
  minForRate: 5,
} as const;

export interface BilingualText {
  en: string;
  uz: string;
}

export interface SkillChange {
  code: string;
  name: string;
  nameUz: string;
  /** Proficiency estimate (0..1) at the start and the end of the week; null = no evidence yet. */
  before: number | null;
  after: number | null;
  evidenceAdded: number;
}

export interface WeekStats {
  week: number;
  startDay: string;
  endDay: string;
  /** Days of the week that have passed (7 for a finished week). */
  daysElapsed: number;
  focusTitle: string;
  nextWeekTitle: string | null;
  plan: { plannedMinutes: number; doneMinutes: number; itemsPlanned: number; itemsDone: number };
  activeDays: number;
  closed: { attempts: number; correct: number };
  vocab: { reviews: number; recalled: number };
  collocations: { reviews: number; recalled: number };
  open: { attempts: number; meanScore: number | null };
  writing: {
    submissions: number;
    evaluations: { day: string; taskType: "TASK1" | "TASK2"; overall: number; context: string }[];
  };
  mocks: { submitted: number; bands: number[] };
  skills: SkillChange[];
  mistakes: { occurrences: number; top: { patternKey: string; title: string; count: number }[]; newPatterns: number };
}

export interface WeeklyReportData extends WeekStats {
  policyVersion: string;
  completionRate: number | null;
  closedAccuracy: number | null;
  vocabRecall: number | null;
  improved: SkillChange[];
  declined: SkillChange[];
  recommendations: BilingualText[];
}

const rate = (num: number, den: number) => (den > 0 ? num / den : null);
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function buildWeeklyReport(stats: WeekStats): WeeklyReportData {
  const completionRate = rate(stats.plan.doneMinutes, stats.plan.plannedMinutes);
  const closedAccuracy = rate(stats.closed.correct, stats.closed.attempts);
  const vocabRecall = rate(stats.vocab.recalled, stats.vocab.reviews);

  const changed = stats.skills.filter((s) => s.before !== null && s.after !== null);
  const improved = changed
    .filter((s) => s.after! - s.before! >= REPORT_POLICY.notableChange - 1e-9)
    .sort((a, b) => b.after! - b.before! - (a.after! - a.before!));
  const declined = changed
    .filter((s) => s.before! - s.after! >= REPORT_POLICY.notableChange - 1e-9)
    .sort((a, b) => a.after! - a.before! - (b.after! - b.before!));

  const recs: BilingualText[] = [];

  if (completionRate !== null && completionRate < REPORT_POLICY.lowCompletion) {
    recs.push({
      en: `You completed ${pct(completionRate)} of the planned time. Short daily sessions work better than occasional long ones: finish at least the first three blocks of each day's plan.`,
      uz: `Rejalashtirilgan vaqtning ${pct(completionRate)} qismini bajardingiz. Har kuni qisqa mashg'ulot vaqti-vaqti bilan uzoq mashg'ulotdan samaraliroq: har kungi rejaning kamida birinchi uchta blokini bajaring.`,
    });
  }

  const topMistake = stats.mistakes.top[0];
  if (topMistake && topMistake.count >= REPORT_POLICY.recurringMistakeMin) {
    recs.push({
      en: `Your most repeated error this week was "${topMistake.title}" (${topMistake.count}×). Start next week with a Mistake Bank review of this pattern.`,
      uz: `Bu haftadagi eng ko'p takrorlangan xato: "${topMistake.title}" (${topMistake.count} marta). Keyingi haftani shu xato bo'yicha Mistake Bank mashqidan boshlang.`,
    });
  }

  const weakest = stats.skills
    .filter((s) => s.after !== null && s.after < REPORT_POLICY.weakSkill && s.evidenceAdded >= REPORT_POLICY.minEvidenceForWeak)
    .sort((a, b) => a.after! - b.after!)[0];
  if (weakest) {
    recs.push({
      en: `Your estimate for ${weakest.name} is about ${pct(weakest.after!)} (from ${weakest.evidenceAdded} answers this week). Keep it in focus next week; the daily plan will give it extra time.`,
      uz: `${weakest.nameUz} bo'yicha taxminiy darajangiz ${pct(weakest.after!)} (bu haftadagi ${weakest.evidenceAdded} ta javob asosida). Keyingi haftada ham unga e'tibor bering — kunlik reja unga ko'proq vaqt ajratadi.`,
    });
  }

  if (stats.writing.submissions === 0 && stats.daysElapsed >= 7) {
    recs.push({
      en: "You did not write a full Task 1 or Task 2 text this week. Write at least one next week so the examiner can track your four criteria.",
      uz: "Bu hafta to'liq Task 1 yoki Task 2 matni yozmadingiz. Keyingi haftada kamida bittasini yozing — shunda to'rt mezon bo'yicha o'sishingiz kuzatiladi.",
    });
  }

  if (vocabRecall !== null && stats.vocab.reviews >= REPORT_POLICY.minReviewsForRecall && vocabRecall < REPORT_POLICY.lowRecall) {
    recs.push({
      en: `Vocabulary recall was ${pct(vocabRecall)}. Say each word in a sentence of your own before checking, and rate yourself honestly: the schedule then brings difficult words back sooner.`,
      uz: `So'zlarni eslash darajasi ${pct(vocabRecall)}. Javobni ko'rishdan oldin har bir so'zni o'z gapingizda ishlating va o'zingizni halol baholang — shunda qiyin so'zlar tezroq qaytadi.`,
    });
  }

  if (recs.length === 0) {
    recs.push(
      stats.nextWeekTitle
        ? {
            en: `A solid week. Keep the same routine and move on to next week's focus: ${stats.nextWeekTitle}.`,
            uz: `Yaxshi hafta. Shu tartibni saqlang va keyingi haftaning mavzusiga o'ting: ${stats.nextWeekTitle}.`,
          }
        : {
            en: "A solid week. Keep the same routine and review your checkpoint results to choose the next focus.",
            uz: "Yaxshi hafta. Shu tartibni saqlang va keyingi yo'nalishni tanlash uchun nazorat natijalarini ko'rib chiqing.",
          },
    );
  }

  return {
    ...stats,
    policyVersion: REPORT_POLICY.version,
    completionRate,
    closedAccuracy,
    vocabRecall,
    improved,
    declined,
    recommendations: recs.slice(0, REPORT_POLICY.maxRecommendations),
  };
}
