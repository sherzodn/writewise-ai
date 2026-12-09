import { z } from "zod";
import { FEEDBACK_CATEGORIES, quoteAppearsIn } from "./writing-evaluation";
import { daysBetween } from "./dates";

/**
 * Sentence Gym & Paragraph Lab: open production marked by the AI against a rubric.
 * The model rates each rubric criterion; the SERVER computes the score and the verdict,
 * verifies every quoted error against the student's text, and rejects malformed output.
 */

export const OPEN_SCHEMA_VERSION = "open-production-v1";

export type OpenTaskKind = "WORD_SENTENCE" | "COLLOCATION_SENTENCE" | "PHRASE_SENTENCE" | "SENTENCE_COMBINING" | "PARAGRAPH";
export const GYM_KINDS: OpenTaskKind[] = ["WORD_SENTENCE", "COLLOCATION_SENTENCE", "PHRASE_SENTENCE", "SENTENCE_COMBINING"];

export interface RubricItem {
  id: string;
  label: string;
  description: string;
  weight: number;
}

export const OPEN_POLICY = {
  version: "open-v1",
  ratingValue: { MET: 1, PARTLY: 0.5, NOT_MET: 0 } as const,
  meetsAt: 0.8,
  partlyAt: 0.5,
  maxErrors: 6,
  /** A task attempted within this many days is skipped while fresher tasks exist. */
  recentDays: 3,
} as const;

const ERROR_CATEGORIES = FEEDBACK_CATEGORIES.filter((c) => c !== "STYLISTIC_IMPROVEMENT") as [string, ...string[]];
export type OpenErrorCategory = Exclude<(typeof FEEDBACK_CATEGORIES)[number], "STYLISTIC_IMPROVEMENT">;

/** What the model must return (no numeric fields: the score is computed here). */
export const WireOpenSchema = z.object({
  rubric: z.array(z.object({ id: z.string(), rating: z.enum(["MET", "PARTLY", "NOT_MET"]), comment: z.string() })),
  errors: z.array(
    z.object({
      original: z.string(),
      category: z.enum(ERROR_CATEGORIES),
      explanation: z.string(),
      explanationUz: z.string(),
      corrected: z.string(),
      patternKey: z.string().nullable(),
    }),
  ),
  feedback: z.string(),
  feedbackUz: z.string(),
  improvedVersion: z.string().nullable(),
});
export type WireOpen = z.infer<typeof WireOpenSchema>;

export type Rating = "MET" | "PARTLY" | "NOT_MET";
export type OpenVerdict = "MEETS" | "PARTLY" | "NOT_YET";

export interface CheckedOpenEvaluation {
  schemaVersion: string;
  ratings: { id: string; label: string; rating: Rating; comment: string }[];
  errors: { original: string; category: OpenErrorCategory; explanation: string; explanationUz: string; corrected: string; patternKey: string | null }[];
  feedback: string;
  feedbackUz: string;
  improvedVersion: string | null;
  score: number;
  verdict: OpenVerdict;
  droppedItems: number;
}

export function rubricScore(rubric: RubricItem[], ratings: Map<string, Rating>): number {
  const total = rubric.reduce((a, r) => a + r.weight, 0);
  if (total <= 0) return 0;
  const got = rubric.reduce((a, r) => a + r.weight * OPEN_POLICY.ratingValue[ratings.get(r.id) ?? "NOT_MET"], 0);
  return Math.round((got / total) * 1000) / 1000;
}

export function verdictFor(score: number): OpenVerdict {
  return score >= OPEN_POLICY.meetsAt ? "MEETS" : score >= OPEN_POLICY.partlyAt ? "PARTLY" : "NOT_YET";
}

export type OpenCheckResult = { ok: true; value: CheckedOpenEvaluation } | { ok: false; issues: string[] };

export function checkOpenEvaluation(raw: unknown, ctx: { rubric: RubricItem[]; response: string }): OpenCheckResult {
  const parsed = WireOpenSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) };
  const w = parsed.data;
  const issues: string[] = [];

  const ids = new Set(ctx.rubric.map((r) => r.id));
  const ratings = new Map<string, Rating>();
  const comments = new Map<string, string>();
  for (const r of w.rubric) {
    if (!ids.has(r.id)) issues.push(`unknown rubric id ${r.id}`);
    else if (ratings.has(r.id)) issues.push(`duplicate rubric id ${r.id}`);
    else {
      ratings.set(r.id, r.rating);
      comments.set(r.id, r.comment.trim());
    }
  }
  for (const id of ids) if (!ratings.has(id)) issues.push(`missing rubric id ${id}`);
  if (!w.feedback.trim()) issues.push("empty feedback");

  const verified = w.errors.filter((e) => e.original.trim() && e.corrected.trim() && quoteAppearsIn(e.original, ctx.response));
  const dropped = w.errors.length - verified.length;
  if (w.errors.length >= 3 && dropped > w.errors.length / 2) issues.push(`${dropped} of ${w.errors.length} errors quote text that is not in the response`);
  if (issues.length) return { ok: false, issues };

  const score = rubricScore(ctx.rubric, ratings);
  return {
    ok: true,
    value: {
      schemaVersion: OPEN_SCHEMA_VERSION,
      ratings: ctx.rubric.map((r) => ({ id: r.id, label: r.label, rating: ratings.get(r.id)!, comment: comments.get(r.id) ?? "" })),
      errors: verified.slice(0, OPEN_POLICY.maxErrors).map((e) => ({
        original: e.original.trim(),
        category: e.category as OpenErrorCategory,
        explanation: e.explanation.trim(),
        explanationUz: e.explanationUz.trim(),
        corrected: e.corrected.trim(),
        patternKey: e.patternKey,
      })),
      feedback: w.feedback.trim(),
      feedbackUz: w.feedbackUz.trim(),
      improvedVersion: w.improvedVersion?.trim() || null,
      score,
      verdict: verdictFor(score),
      droppedItems: dropped,
    },
  };
}

// ───────────── Deterministic pre-check (no AI call, no budget used) ─────────────

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;
}

export function countSentences(text: string): number {
  return text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter((s) => /[\p{L}]/u.test(s)).length;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** True when one of the forms appears as whole words (case-insensitive, flexible spacing). */
export function containsForm(text: string, form: string): boolean {
  const pattern = form
    .trim()
    .split(/\s+/)
    .map(escapeRe)
    .join("\\s+");
  return new RegExp(`(^|[^\\p{L}])${pattern}($|[^\\p{L}])`, "iu").test(text);
}

export interface PrecheckTask {
  kind: OpenTaskKind;
  minWords: number;
  maxWords: number;
  maxSentences: number | null;
  requiredAny: string[][];
  inputs: string[];
}

/** Problems a student can fix before any marking happens (empty list = ready to mark). */
export function precheckOpenResponse(task: PrecheckTask, response: string): string[] {
  const issues: string[] = [];
  const words = countWords(response);
  if (words < task.minWords) issues.push(`Write at least ${task.minWords} words (you have ${words}).`);
  if (words > task.maxWords) issues.push(`Keep it to ${task.maxWords} words or fewer (you have ${words}).`);
  if (task.maxSentences !== null && countSentences(response) > task.maxSentences) {
    issues.push(task.maxSentences === 1 ? "Write ONE sentence: combine the ideas instead of listing them." : `Use at most ${task.maxSentences} sentences.`);
  }
  for (const group of task.requiredAny) {
    if (!group.some((f) => containsForm(response, f))) issues.push(`Use “${group[0]}” (any correct form) in your answer.`);
  }
  if (task.inputs.length > 1 && squash(response) === squash(task.inputs.join(" "))) {
    issues.push("Rewrite the ideas in your own sentence instead of copying the input.");
  }
  return issues;
}

// ───────────── Task selection ─────────────

export interface SkillEvidence {
  evidenceCount: number;
  recentMean: number | null;
}

export interface OpenCandidate {
  id: string;
  kind: OpenTaskKind;
  difficulty: number;
  /** Evidence for the skill this task practises. */
  skill: SkillEvidence;
  /** The task practises a word or collocation the student already has in an SRS deck. */
  inDeck: boolean;
}

export interface OpenHistory {
  count: number;
  lastAt: Date;
}

/**
 * Target difficulty from evidence. No evidence → a moderate start (never assume weakness or strength);
 * consistent success → harder; low scores → easier (scaffold).
 */
export function targetDifficulty(skill: SkillEvidence): number {
  if (skill.evidenceCount === 0 || skill.recentMean === null) return 2;
  if (skill.evidenceCount >= 3 && skill.recentMean >= 0.8) return 4;
  if (skill.recentMean >= 0.6) return 3;
  return 2;
}

/**
 * Deterministic next task: close to the target difficulty for its skill, not seen recently,
 * unseen before seen, a different kind from the last task (variety), SRS-deck items first.
 */
export function selectOpenTask<T extends OpenCandidate>(
  candidates: T[],
  history: Map<string, OpenHistory>,
  now: Date,
  lastKind: OpenTaskKind | null = null,
): T | null {
  if (!candidates.length) return null;
  const fresh = candidates.filter((c) => {
    const h = history.get(c.id);
    return !h || daysBetween(h.lastAt, now) >= OPEN_POLICY.recentDays;
  });
  const pool = fresh.length ? fresh : candidates;
  const distance = (c: OpenCandidate) => Math.abs(c.difficulty - targetDifficulty(c.skill));
  return [...pool].sort((a, b) => {
    const ha = history.get(a.id);
    const hb = history.get(b.id);
    return (
      distance(a) - distance(b) ||
      (ha ? 1 : 0) - (hb ? 1 : 0) ||
      (a.kind === lastKind ? 1 : 0) - (b.kind === lastKind ? 1 : 0) ||
      (a.inDeck === b.inDeck ? 0 : a.inDeck ? -1 : 1) ||
      (ha?.count ?? 0) - (hb?.count ?? 0) ||
      (ha?.lastAt.getTime() ?? 0) - (hb?.lastAt.getTime() ?? 0) ||
      a.id.localeCompare(b.id)
    );
  })[0];
}

/** How many tasks complete a plan block of the given length. */
export function openTasksForMinutes(minutes: number, avgSeconds: number): number {
  return Math.min(8, Math.max(1, Math.round((minutes * 60) / Math.max(60, avgSeconds))));
}
