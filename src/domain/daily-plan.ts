import type { SkillPriority } from "./priority";

export type PlanActivity =
  | "DIAGNOSTIC"
  | "VOCAB_SRS"
  | "COLLOCATIONS"
  | "GRAMMAR"
  | "SENTENCE"
  | "WRITING"
  | "MISTAKE_REVIEW";

export interface PlanItemDraft {
  activity: PlanActivity;
  skillCode: string | null;
  patternKey: string | null;
  minutes: number;
  priorityScore: number | null;
  reason: string;
  reasonUz: string;
}

export interface PlanInput {
  budgetMinutes: number;
  diagnosticCompleted: boolean;
  vocabDue: number;
  vocabNewAvailable: number;
  /** Ranked (highest first) priorities of practice-enabled grammar skills. */
  grammar: SkillPriority[];
  collocation: SkillPriority | null;
  sentence: SkillPriority | null;
  /** Active mistake patterns, most important first. */
  activeMistakes: { patternKey: string; title: string; occurrenceCount: number }[];
  writingAvailable: boolean;
}

export const PLAN_POLICY = {
  version: "plan-v1",
  base: { VOCAB_SRS: 15, COLLOCATIONS: 10, GRAMMAR: 15, SENTENCE: 15, WRITING: 25, MISTAKE_REVIEW: 10 },
  baseBudget: 90,
  minBlock: 5,
  /** Fewer reviewable cards than this → vocab block shrinks. */
  lightVocabThreshold: 8,
  lightVocabMinutes: 10,
  newCardsPerDay: 8,
  /** Split grammar across two topics when it has at least this many minutes and #2 is close to #1. */
  splitGrammarMinutes: 20,
  splitGrammarRatio: 0.8,
} as const;

const roundTo5 = (m: number) => Math.max(PLAN_POLICY.minBlock, Math.round(m / 5) * 5);

export function buildDailyPlan(input: PlanInput): PlanItemDraft[] {
  if (input.budgetMinutes < PLAN_POLICY.minBlock) return [];
  const items = input.diagnosticCompleted ? regularPlan(input) : diagnosticPlan(input);
  return fitToBudget(items, input.budgetMinutes);
}

function diagnosticPlan(input: PlanInput): PlanItemDraft[] {
  const items: PlanItemDraft[] = [
    {
      activity: "DIAGNOSTIC",
      skillCode: null,
      patternKey: null,
      minutes: 60,
      priorityScore: null,
      reason: "Start with the diagnostic so every later plan is based on real evidence of your level.",
      reasonUz: "Diagnostikadan boshlang — keyingi rejalar darajangiz haqidagi haqiqiy ma'lumotga asoslanadi.",
    },
  ];
  if (input.vocabDue + input.vocabNewAvailable > 0) {
    items.push(vocabItem(input, PLAN_POLICY.base.VOCAB_SRS));
  }
  return items;
}

function vocabItem(input: PlanInput, minutes: number): PlanItemDraft {
  const newCards = Math.min(PLAN_POLICY.newCardsPerDay, input.vocabNewAvailable);
  return {
    activity: "VOCAB_SRS",
    skillCode: "vocabulary.active_recall",
    patternKey: null,
    minutes,
    priorityScore: null,
    reason:
      input.vocabDue > 0
        ? `${input.vocabDue} vocabulary card(s) are due for review, plus up to ${newCards} new word(s).`
        : `Learn up to ${newCards} new academic word(s) with active recall.`,
    reasonUz:
      input.vocabDue > 0
        ? `${input.vocabDue} ta so'zni takrorlash vaqti keldi, yana ${newCards} tagacha yangi so'z.`
        : `${newCards} tagacha yangi akademik so'zni faol eslash orqali o'rganing.`,
  };
}

function regularPlan(input: PlanInput): PlanItemDraft[] {
  const b = PLAN_POLICY.base;
  let freed = 0;
  const items: PlanItemDraft[] = [];

  // Vocabulary
  const reviewable = input.vocabDue + Math.min(PLAN_POLICY.newCardsPerDay, input.vocabNewAvailable);
  let vocabMinutes: number = b.VOCAB_SRS;
  if (reviewable === 0) {
    freed += vocabMinutes;
    vocabMinutes = 0;
  } else if (reviewable < PLAN_POLICY.lightVocabThreshold) {
    freed += vocabMinutes - PLAN_POLICY.lightVocabMinutes;
    vocabMinutes = PLAN_POLICY.lightVocabMinutes;
  }

  // Mistake review
  const topMistake = input.activeMistakes[0] ?? null;
  const reviewMinutes = topMistake ? b.MISTAKE_REVIEW : 0;
  if (!topMistake) freed += b.MISTAKE_REVIEW;

  // Writing
  const writingMinutes = input.writingAvailable ? b.WRITING : 0;
  if (!input.writingAvailable) freed += b.WRITING;

  // Collocation / sentence (fall back to grammar if their content is missing)
  const collMinutes = input.collocation ? b.COLLOCATIONS : 0;
  if (!input.collocation) freed += b.COLLOCATIONS;
  const sentMinutes = input.sentence ? b.SENTENCE : 0;
  if (!input.sentence) freed += b.SENTENCE;

  if (vocabMinutes > 0) items.push(vocabItem(input, vocabMinutes));

  if (input.collocation) {
    items.push(fromPriority("COLLOCATIONS", input.collocation, collMinutes));
  }

  // Grammar gets base minutes + everything freed above.
  const grammarMinutes = input.grammar.length ? b.GRAMMAR + freed : 0;
  const [g1, g2] = input.grammar;
  if (g1) {
    const split =
      g2 && grammarMinutes >= PLAN_POLICY.splitGrammarMinutes && g2.score >= g1.score * PLAN_POLICY.splitGrammarRatio;
    if (split) {
      const first = roundTo5(grammarMinutes * 0.6);
      items.push(fromPriority("GRAMMAR", g1, first));
      items.push(fromPriority("GRAMMAR", g2, grammarMinutes - first));
    } else {
      items.push(fromPriority("GRAMMAR", g1, grammarMinutes));
    }
  }

  if (input.sentence) items.push(fromPriority("SENTENCE", input.sentence, sentMinutes));

  if (writingMinutes > 0) {
    items.push({
      activity: "WRITING",
      skillCode: null,
      patternKey: null,
      minutes: writingMinutes,
      priorityScore: null,
      reason: "Timed writing turns today's micro-skills into connected paragraphs. Your text is saved for evaluation.",
      reasonUz: "Vaqtli yozish bugungi mikro-ko'nikmalarni bog'langan paragraflarga aylantiradi. Matningiz baholash uchun saqlanadi.",
    });
  }

  if (topMistake) {
    items.push({
      activity: "MISTAKE_REVIEW",
      skillCode: null,
      patternKey: topMistake.patternKey,
      minutes: reviewMinutes,
      priorityScore: null,
      reason: `Revise your most frequent recurring mistake: "${topMistake.title}" (${topMistake.occurrenceCount}×).`,
      reasonUz: `Eng ko'p takrorlanadigan xatoingizni qayta ishlang: "${topMistake.title}" (${topMistake.occurrenceCount} marta).`,
    });
  }
  return items;
}

function fromPriority(activity: PlanActivity, p: SkillPriority, minutes: number): PlanItemDraft {
  return {
    activity,
    skillCode: p.skillCode,
    patternKey: null,
    minutes,
    priorityScore: p.score,
    reason: p.reason,
    reasonUz: p.reasonUz,
  };
}

/**
 * Scale a 90-minute plan to the student's budget and guarantee the total never exceeds it.
 * Blocks are rounded to 5 minutes; if rounding overshoots, the largest blocks are trimmed,
 * and blocks below the minimum are dropped (lowest priority = last in the list first).
 */
export function fitToBudget(items: PlanItemDraft[], budget: number): PlanItemDraft[] {
  const total = items.reduce((a, i) => a + i.minutes, 0);
  if (total === 0) return [];
  let result = items.map((i) => ({ ...i }));
  // Plans are designed for the 90-minute base budget; scale proportionally (never pad a short plan).
  if (budget !== PLAN_POLICY.baseBudget) {
    const factor = budget / PLAN_POLICY.baseBudget;
    result = result.map((i) => ({ ...i, minutes: roundTo5(i.minutes * factor) }));
  }
  let sum = result.reduce((a, i) => a + i.minutes, 0);
  while (sum > budget && result.length) {
    const largest = result.reduce((m, i, idx) => (i.minutes > result[m].minutes ? idx : m), 0);
    if (result[largest].minutes > PLAN_POLICY.minBlock) {
      result[largest].minutes -= 5;
    } else {
      result.pop();
    }
    sum = result.reduce((a, i) => a + i.minutes, 0);
  }
  return result.filter((i) => i.minutes >= PLAN_POLICY.minBlock);
}

export function planTotal(items: { minutes: number }[]): number {
  return items.reduce((a, i) => a + i.minutes, 0);
}

/** How many exercises fit in a block of the given length. */
export function exercisesForMinutes(minutes: number, avgSeconds = 75): number {
  return Math.min(15, Math.max(4, Math.round((minutes * 60) / avgSeconds)));
}
