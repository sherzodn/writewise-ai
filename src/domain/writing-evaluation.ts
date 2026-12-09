/**
 * Pure rules for AI writing evaluations: the versioned output schema, band arithmetic,
 * evidence checks and the mapping from sentence feedback to the Mistake Bank.
 * No I/O. The LLM is never trusted: everything it returns passes through `checkEvaluation`.
 */
import { z } from "zod";

export const EVALUATION_SCHEMA_VERSION = "writing-evaluation-v1";
export const REVISION_SCHEMA_VERSION = "revision-check-v1";

export type TaskType = "TASK1" | "TASK2";

export const CRITERIA = {
  TASK1: ["TASK_ACHIEVEMENT", "COHERENCE_COHESION", "LEXICAL_RESOURCE", "GRAMMATICAL_RANGE_ACCURACY"],
  TASK2: ["TASK_RESPONSE", "COHERENCE_COHESION", "LEXICAL_RESOURCE", "GRAMMATICAL_RANGE_ACCURACY"],
} as const;

export type Criterion =
  | "TASK_ACHIEVEMENT"
  | "TASK_RESPONSE"
  | "COHERENCE_COHESION"
  | "LEXICAL_RESOURCE"
  | "GRAMMATICAL_RANGE_ACCURACY";

export const CRITERION_LABEL: Record<Criterion, string> = {
  TASK_ACHIEVEMENT: "Task Achievement",
  TASK_RESPONSE: "Task Response",
  COHERENCE_COHESION: "Coherence and Cohesion",
  LEXICAL_RESOURCE: "Lexical Resource",
  GRAMMATICAL_RANGE_ACCURACY: "Grammatical Range and Accuracy",
};

/** Learner-model skill fed by each criterion. */
export const CRITERION_SKILL: Record<Criterion, string> = {
  TASK_ACHIEVEMENT: "ielts.task_achievement",
  TASK_RESPONSE: "ielts.task_response",
  COHERENCE_COHESION: "ielts.coherence_cohesion",
  LEXICAL_RESOURCE: "ielts.lexical_resource",
  GRAMMATICAL_RANGE_ACCURACY: "ielts.grammatical_range_accuracy",
};

export const FEEDBACK_CATEGORIES = [
  "GRAMMAR",
  "SPELLING_PUNCTUATION",
  "WORD_CHOICE",
  "COLLOCATION",
  "AWKWARD_EXPRESSION",
  "COHERENCE_LOGIC",
  "TASK_RELEVANCE",
  "STYLISTIC_IMPROVEMENT",
] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

// ───────────── Wire schema (what the model is asked to produce) ─────────────
// Deliberately free of numeric constraints (structured outputs support only a JSON Schema subset);
// every range and cross-field rule is enforced afterwards by `checkEvaluation`.

const CriterionEnum = z.enum([
  "TASK_ACHIEVEMENT",
  "TASK_RESPONSE",
  "COHERENCE_COHESION",
  "LEXICAL_RESOURCE",
  "GRAMMATICAL_RANGE_ACCURACY",
]);

export const WireEvaluationSchema = z.object({
  taskType: z.enum(["TASK1", "TASK2"]),
  promptRequirements: z.array(z.string()),
  completenessNote: z.string(),
  criteria: z.array(
    z.object({
      criterion: CriterionEnum,
      band: z.number(),
      evidence: z.array(z.string()),
      feedback: z.string(),
      improvements: z.array(z.string()),
    }),
  ),
  estimatedOverallBand: z.number(),
  strengths: z.array(z.object({ point: z.string(), example: z.string() })),
  sentenceFeedback: z.array(
    z.object({
      original: z.string(),
      category: z.enum(FEEDBACK_CATEGORIES),
      explanation: z.string(),
      explanationUz: z.string(),
      corrected: z.string().nullable(),
      alternative: z.string().nullable(),
      practicePrompt: z.string(),
      patternKey: z.string().nullable(),
    }),
  ),
  recurringErrors: z.array(z.object({ pattern: z.string(), description: z.string(), occurrences: z.number() })),
  priorityActions: z.array(z.string()),
  revisionExercises: z.array(z.object({ instruction: z.string(), targetSentence: z.string().nullable() })),
  confidenceAndLimitations: z.object({ confidence: z.enum(["LOW", "MEDIUM", "HIGH"]), notes: z.array(z.string()) }),
});
export type WireEvaluation = z.infer<typeof WireEvaluationSchema>;

export const WireRevisionSchema = z.object({
  verdict: z.enum(["FIXED", "PARTIALLY_FIXED", "NOT_FIXED"]),
  comment: z.string(),
});
export type WireRevision = z.infer<typeof WireRevisionSchema>;

// ───────────── Bands ─────────────

/** A valid IELTS band: 0–9 in half-band steps. */
export function isValidBand(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 9 && Number.isInteger(n * 2);
}

/**
 * Overall band from the four criteria: mean, rounded to the nearest half band, with
 * .25 rounding up to .5 and .75 rounding up to the next whole band (public IELTS convention).
 */
export function overallBand(bands: number[]): number {
  if (bands.length === 0) throw new Error("overallBand needs at least one band");
  const mean = bands.reduce((a, b) => a + b, 0) / bands.length;
  const whole = Math.floor(mean);
  const frac = mean - whole;
  const eps = 1e-9;
  if (frac < 0.25 - eps) return whole;
  if (frac < 0.75 - eps) return whole + 0.5;
  return whole + 1;
}

/** Band → learner-model score in [0,1]. */
export const bandToScore = (band: number) => Math.min(1, Math.max(0, band / 9));

// ───────────── Evidence ─────────────

const squash = (s: string) =>
  s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** True when `quote` appears in `text`, ignoring case, curly quotes and whitespace differences. */
export function quoteAppearsIn(quote: string, text: string): boolean {
  const q = squash(quote);
  return q.length >= 3 && squash(text).includes(q);
}

// ───────────── Validation ─────────────

export interface CheckedFeedbackItem {
  original: string;
  category: FeedbackCategory;
  isError: boolean;
  explanation: string;
  explanationUz: string;
  corrected: string | null;
  alternative: string | null;
  practicePrompt: string;
  patternKey: string | null;
}

export interface CheckedEvaluation {
  schemaVersion: typeof EVALUATION_SCHEMA_VERSION;
  taskType: TaskType;
  criteria: { criterion: Criterion; band: number; evidence: string[]; feedback: string; improvements: string[] }[];
  overallBand: number;
  modelOverallBand: number | null;
  promptRequirements: string[];
  completenessNote: string;
  strengths: { point: string; example: string }[];
  sentenceFeedback: CheckedFeedbackItem[];
  recurringErrors: WireEvaluation["recurringErrors"];
  priorityActions: string[];
  revisionExercises: WireEvaluation["revisionExercises"];
  confidenceAndLimitations: WireEvaluation["confidenceAndLimitations"];
  droppedItems: number;
}

export type CheckResult = { ok: true; value: CheckedEvaluation } | { ok: false; issues: string[] };

export const EVALUATION_LIMITS = { maxSentenceItems: 15, maxEvidencePerCriterion: 4 } as const;

const nonEmpty = (s: string | null | undefined) => typeof s === "string" && s.trim().length > 0;

/**
 * Validate a model reply against the submission. Structural problems (wrong criteria, invalid bands,
 * missing feedback) fail the check so the caller can retry. Individual quotes that are not verbatim
 * in the student's text are dropped and counted, never repaired or invented.
 */
export function checkEvaluation(raw: unknown, ctx: { taskType: TaskType; response: string }): CheckResult {
  const parsed = WireEvaluationSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  const e = parsed.data;
  const issues: string[] = [];

  if (e.taskType !== ctx.taskType) issues.push(`taskType ${e.taskType} does not match ${ctx.taskType}`);

  const expected = CRITERIA[ctx.taskType];
  const seen = new Map<Criterion, (typeof e.criteria)[number]>();
  for (const c of e.criteria) {
    if (!(expected as readonly string[]).includes(c.criterion)) issues.push(`unexpected criterion ${c.criterion}`);
    else if (seen.has(c.criterion)) issues.push(`duplicate criterion ${c.criterion}`);
    else seen.set(c.criterion, c);
    if (!isValidBand(c.band)) issues.push(`invalid band ${c.band} for ${c.criterion}`);
    if (!nonEmpty(c.feedback)) issues.push(`empty feedback for ${c.criterion}`);
  }
  for (const c of expected) if (!seen.has(c)) issues.push(`missing criterion ${c}`);
  if (issues.length) return { ok: false, issues };

  const criteria = expected.map((name) => {
    const c = seen.get(name)!;
    return {
      criterion: name as Criterion,
      band: c.band,
      // Evidence must be the student's own words; unverifiable quotes are removed.
      evidence: c.evidence.filter((q) => quoteAppearsIn(q, ctx.response)).slice(0, EVALUATION_LIMITS.maxEvidencePerCriterion),
      feedback: c.feedback.trim(),
      improvements: c.improvements.filter(nonEmpty),
    };
  });

  let dropped = 0;
  const sentenceFeedback: CheckedFeedbackItem[] = [];
  for (const f of e.sentenceFeedback) {
    const isError = f.category !== "STYLISTIC_IMPROVEMENT";
    const valid =
      quoteAppearsIn(f.original, ctx.response) &&
      nonEmpty(f.explanation) &&
      nonEmpty(f.practicePrompt) &&
      // An error needs a correction; a stylistic suggestion needs an alternative.
      (isError ? nonEmpty(f.corrected) : nonEmpty(f.alternative) || nonEmpty(f.corrected));
    if (!valid || sentenceFeedback.length >= EVALUATION_LIMITS.maxSentenceItems) {
      dropped += 1;
      continue;
    }
    sentenceFeedback.push({
      original: f.original.trim(),
      category: f.category,
      isError,
      explanation: f.explanation.trim(),
      explanationUz: nonEmpty(f.explanationUz) ? f.explanationUz.trim() : "",
      corrected: nonEmpty(f.corrected) ? f.corrected!.trim() : null,
      alternative: nonEmpty(f.alternative) ? f.alternative!.trim() : null,
      practicePrompt: f.practicePrompt.trim(),
      patternKey: nonEmpty(f.patternKey) ? f.patternKey!.trim() : null,
    });
  }
  // If most quoted items were unverifiable, the reply is unreliable as a whole: retry instead.
  if (e.sentenceFeedback.length >= 4 && dropped > e.sentenceFeedback.length / 2) {
    return { ok: false, issues: [`${dropped} of ${e.sentenceFeedback.length} sentence items quote text not found in the response`] };
  }

  return {
    ok: true,
    value: {
      schemaVersion: EVALUATION_SCHEMA_VERSION,
      taskType: ctx.taskType,
      criteria,
      overallBand: overallBand(criteria.map((c) => c.band)),
      modelOverallBand: isValidBand(e.estimatedOverallBand) ? e.estimatedOverallBand : null,
      promptRequirements: e.promptRequirements.filter(nonEmpty),
      completenessNote: e.completenessNote.trim(),
      strengths: e.strengths.filter((s) => nonEmpty(s.point)),
      sentenceFeedback,
      recurringErrors: e.recurringErrors.filter((r) => nonEmpty(r.pattern)),
      priorityActions: e.priorityActions.filter(nonEmpty).slice(0, 5),
      revisionExercises: e.revisionExercises.filter((r) => nonEmpty(r.instruction)),
      confidenceAndLimitations: e.confidenceAndLimitations,
      droppedItems: dropped,
    },
  };
}

// ───────────── Mistake Bank mapping ─────────────

export type MistakeCategoryName =
  | "GRAMMAR"
  | "VOCABULARY"
  | "COLLOCATION"
  | "SENTENCE_STRUCTURE"
  | "PUNCTUATION"
  | "COHERENCE"
  | "TASK_RESPONSE"
  | "TASK_ACHIEVEMENT";

interface GenericPattern {
  patternKey: string;
  category: MistakeCategoryName;
  title: string;
  skillCode: string | null;
  severity: number;
}

/** Fallback pattern per feedback category when the model's patternKey is not a known content pattern. */
export function genericPattern(category: Exclude<FeedbackCategory, "STYLISTIC_IMPROVEMENT">, taskType: TaskType): GenericPattern {
  switch (category) {
    case "GRAMMAR":
      return { patternKey: "writing.grammar.general", category: "GRAMMAR", title: "Grammar errors in writing", skillCode: null, severity: 2 };
    case "SPELLING_PUNCTUATION":
      return { patternKey: "writing.mechanics.spelling_punctuation", category: "PUNCTUATION", title: "Spelling and punctuation", skillCode: "sentence.construction", severity: 1 };
    case "WORD_CHOICE":
      return { patternKey: "writing.vocabulary.word_choice", category: "VOCABULARY", title: "Imprecise word choice", skillCode: "vocabulary.active_recall", severity: 2 };
    case "COLLOCATION":
      return { patternKey: "writing.collocation.unnatural", category: "COLLOCATION", title: "Unnatural collocations", skillCode: "collocation.academic", severity: 2 };
    case "AWKWARD_EXPRESSION":
      return { patternKey: "writing.sentence.awkward", category: "SENTENCE_STRUCTURE", title: "Awkward but understandable phrasing", skillCode: "sentence.construction", severity: 1 };
    case "COHERENCE_LOGIC":
      return { patternKey: "writing.coherence.logic", category: "COHERENCE", title: "Coherence and logical links", skillCode: "ielts.coherence_cohesion", severity: 2 };
    case "TASK_RELEVANCE":
      return taskType === "TASK1"
        ? { patternKey: "writing.task.relevance", category: "TASK_ACHIEVEMENT", title: "Off-task or unsupported content", skillCode: "ielts.task_achievement", severity: 3 }
        : { patternKey: "writing.task.relevance", category: "TASK_RESPONSE", title: "Off-task or unsupported content", skillCode: "ielts.task_response", severity: 3 };
  }
}
