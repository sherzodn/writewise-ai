import type { SkillPriority } from "./priority";

export type PlanActivity =
  | "DIAGNOSTIC"
  | "VOCAB_SRS"
  | "COLLOCATIONS"
  | "GRAMMAR"
  | "SENTENCE"
  | "WRITING"
  | "MISTAKE_REVIEW"
  | "COLLOCATION_SRS"
  | "SENTENCE_GYM"
  | "PARAGRAPH"
  | "CHECKPOINT"
  | "MOCK_EXAM";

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
  /** Collocation SRS cards (Phase 3). */
  collocationCards?: { due: number; newAvailable: number };
  /** AI-marked Sentence Gym and Paragraph Lab (need AI configured and published tasks). */
  sentenceGymAvailable?: boolean;
  paragraphLabAvailable?: boolean;
  /** Evidence for sentence construction, to decide between scaffolded practice and open production. */
  sentenceEvidence?: { evidenceCount: number; recentMean: number | null };
  /** Whole days since the last full writing task (diagnostic or practice), null if none. */
  daysSinceFullWriting?: number | null;
  /** 90-day programme (Phase 4); absent before the diagnostic. */
  programme?: {
    week: number;
    weekTitle: string;
    /** e.g. "Task 1: line graphs, bar charts". */
    writingFocus: string | null;
    checkpointDue: number | null;
    mockDue: boolean;
  };
}

export const PLAN_POLICY = {
  version: "plan-v3",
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
  collocationNewPerDay: 5,
  /** Open sentence production only after enough closed evidence at a reasonable accuracy (scaffold first). */
  gymMinEvidence: 4,
  gymMinMean: 0.6,
  /** A full task within this many days → today's writing block is a Paragraph Lab session instead. */
  paragraphAfterWritingDays: 2,
} as const;

/** Scaffold first: open production once closed sentence practice shows enough accuracy. */
export function sentenceGymReady(e: { evidenceCount: number; recentMean: number | null } | undefined): boolean {
  return Boolean(e && e.evidenceCount >= PLAN_POLICY.gymMinEvidence && e.recentMean !== null && e.recentMean >= PLAN_POLICY.gymMinMean);
}

const roundTo5 = (m: number) => Math.max(PLAN_POLICY.minBlock, Math.round(m / 5) * 5);

export function buildDailyPlan(input: PlanInput): PlanItemDraft[] {
  if (input.budgetMinutes < PLAN_POLICY.minBlock) return [];
  if (!input.diagnosticCompleted) return fitToBudget(diagnosticPlan(input), input.budgetMinutes);

  // Fixed-length assessment blocks first (never scaled), then the regular plan in the time left.
  const fixed = assessmentBlocks(input);
  const left = input.budgetMinutes - planTotal(fixed);
  const hasMock = fixed.some((f) => f.activity === "MOCK_EXAM");
  // The mock exam is today's full writing, so the regular writing block is dropped.
  const regular = left >= PLAN_POLICY.minBlock ? fitToBudget(regularPlan(hasMock ? { ...input, writingAvailable: false } : input), left) : [];
  return [...fixed, ...regular];
}

export const CHECKPOINT_TEST_MINUTES = 30;
export const MOCK_EXAM_MINUTES = 60;

function assessmentBlocks(input: PlanInput): PlanItemDraft[] {
  const p = input.programme;
  if (!p) return [];
  const blocks: PlanItemDraft[] = [];
  if (p.checkpointDue && input.budgetMinutes >= CHECKPOINT_TEST_MINUTES) {
    const day = p.checkpointDue * 30;
    blocks.push({
      activity: "CHECKPOINT",
      skillCode: null,
      patternKey: null,
      minutes: CHECKPOINT_TEST_MINUTES,
      priorityScore: null,
      reason: `Day-${day} checkpoint: the diagnostic questions again, so you can see exactly what has changed since you started.`,
      reasonUz: `${day}-kun nazorati: diagnostika savollari qaytadan — boshlaganingizdan beri nima o'zgarganini aniq ko'rasiz.`,
    });
  }
  if (p.mockDue && input.budgetMinutes - planTotal(blocks) >= MOCK_EXAM_MINUTES) {
    blocks.push({
      activity: "MOCK_EXAM",
      skillCode: null,
      patternKey: null,
      minutes: MOCK_EXAM_MINUTES,
      priorityScore: null,
      reason: p.checkpointDue
        ? "Timed mock exam for the checkpoint: Task 1 and Task 2 in 60 minutes, as in the real test."
        : `Timed mock exam (${p.weekTitle}): Task 1 and Task 2 in 60 minutes, as in the real test.`,
      reasonUz: "Vaqtli mock imtihon: Task 1 va Task 2 — 60 daqiqada, xuddi haqiqiy imtihondagidek.",
    });
  }
  return blocks;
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

  // Collocations: spaced recall when cards are reviewable, otherwise targeted practice.
  const cards = input.collocationCards ?? { due: 0, newAvailable: 0 };
  const collNew = Math.min(PLAN_POLICY.collocationNewPerDay, cards.newAvailable);
  const collSrs = cards.due + collNew > 0;
  const hasColl = collSrs || Boolean(input.collocation);
  if (!hasColl) freed += b.COLLOCATIONS;

  // Sentence work: closed (scaffolded) practice until there is enough accurate evidence, then the Sentence Gym.
  const gym = Boolean(input.sentenceGymAvailable) && sentenceGymReady(input.sentenceEvidence);
  const hasSentence = gym || Boolean(input.sentence);
  if (!hasSentence) freed += b.SENTENCE;

  if (vocabMinutes > 0) items.push(vocabItem(input, vocabMinutes));

  if (collSrs) {
    items.push({
      activity: "COLLOCATION_SRS",
      skillCode: "collocation.academic",
      patternKey: null,
      minutes: b.COLLOCATIONS,
      priorityScore: input.collocation?.score ?? null,
      reason:
        cards.due > 0
          ? `${cards.due} collocation card(s) are due, plus up to ${collNew} new one(s): recall the missing word, then use it.`
          : `Learn up to ${collNew} new collocation(s) with active recall.`,
      reasonUz:
        cards.due > 0
          ? `${cards.due} ta kollokatsiyani takrorlash vaqti keldi, yana ${collNew} tagacha yangisi.`
          : `${collNew} tagacha yangi kollokatsiyani faol eslash orqali o'rganing.`,
    });
  } else if (input.collocation) {
    items.push(fromPriority("COLLOCATIONS", input.collocation, b.COLLOCATIONS));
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

  if (gym) {
    const pct = Math.round((input.sentenceEvidence?.recentMean ?? 0) * 100);
    items.push({
      activity: "SENTENCE_GYM",
      skillCode: "sentence.construction",
      patternKey: null,
      minutes: b.SENTENCE,
      priorityScore: input.sentence?.score ?? null,
      reason: `Your recent sentence accuracy is ${pct}%, so today you build your own sentences in the Sentence Gym (AI-marked).`,
      reasonUz: `So'nggi gap tuzish aniqligingiz ${pct}% — bugun Sentence Gym'da o'z gaplaringizni tuzasiz (AI baholaydi).`,
    });
  } else if (input.sentence) {
    items.push(fromPriority("SENTENCE", input.sentence, b.SENTENCE));
  }

  const paragraphDay =
    Boolean(input.paragraphLabAvailable) &&
    input.daysSinceFullWriting !== null &&
    input.daysSinceFullWriting !== undefined &&
    input.daysSinceFullWriting < PLAN_POLICY.paragraphAfterWritingDays;

  if (writingMinutes > 0 && paragraphDay) {
    items.push({
      activity: "PARAGRAPH",
      skillCode: "paragraph.development",
      patternKey: null,
      minutes: writingMinutes,
      priorityScore: null,
      reason: "You wrote a full task recently, so today's writing block builds one strong paragraph at a time in the Paragraph Lab.",
      reasonUz: "Yaqinda to'liq topshiriq yozdingiz, shuning uchun bugun Paragraph Lab'da bitta kuchli paragraf ustida ishlaysiz.",
    });
  } else if (writingMinutes > 0) {
    items.push({
      activity: "WRITING",
      skillCode: null,
      patternKey: null,
      minutes: writingMinutes,
      priorityScore: null,
      reason:
        "Timed writing turns today's micro-skills into connected paragraphs. Your text is saved for evaluation." +
        (input.programme?.writingFocus ? ` This week: ${input.programme.writingFocus}.` : ""),
      reasonUz:
        "Vaqtli yozish bugungi mikro-ko'nikmalarni bog'langan paragraflarga aylantiradi. Matningiz baholash uchun saqlanadi." +
        (input.programme?.writingFocus ? ` Shu hafta: ${input.programme.writingFocus}.` : ""),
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
