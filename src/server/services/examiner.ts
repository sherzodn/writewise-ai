import {
  bandToScore,
  checkEvaluation,
  CRITERION_SKILL,
  genericPattern,
  WireEvaluationSchema,
  WireRevisionSchema,
  type CheckedEvaluation,
  type TaskType,
} from "@/domain/writing-evaluation";
import { localDay } from "@/domain/dates";
import { describeVisual, Task1VisualSchema } from "@/domain/task1-visual";
import type { Db } from "@/server/db";
import { buildManualPrompt, getProvider, LlmError, MANUAL_PROVIDER, PROMPTS, promptHash, type LlmProvider } from "@/server/ai";
import type { AIFeature, AIUsageStatus, MistakeCategory, Prisma } from "@/generated/prisma/client";
import { recordMistake, recordPatternSuccess } from "./mistakes";
import { recordSkillObservation } from "./skills";
import { ServiceError, type DbOrTx, type StudentCtx } from "./types";

/** A positive integer from the environment, or the default (a typo must never disable the budget). */
function envLimit(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export const AI_POLICY = {
  /** Full evaluations a student may start per local day (retries inside one run do not count). */
  evaluationsPerDay: envLimit("AI_DAILY_EVALUATIONS", 6),
  /** Revision checks per local day. */
  revisionChecksPerDay: envLimit("AI_DAILY_REVISION_CHECKS", 40),
  /** Sentence Gym / Paragraph Lab answers marked per local day. */
  openChecksPerDay: envLimit("AI_DAILY_OPEN_CHECKS", 40),
  /** Model calls per run: the first try plus one retry after malformed or unverifiable output. */
  maxAttempts: 2,
  /** A claim older than this is treated as abandoned (e.g. the server restarted mid-call). */
  staleClaimMs: 10 * 60_000,
  evaluationMaxTokens: 32_000,
  revisionMaxTokens: 4_000,
  openMaxTokens: 8_000,
  /** Difficulty used when a criterion band is folded into the mastery model. */
  criterionDifficulty: 3,
  maxRevisionChars: 1_000,
} as const;

interface Opts {
  provider?: LlmProvider;
  now?: Date;
}

/** Retries make sense only for a live model; a pasted reply would just be read again. */
export function attemptsFor(provider: LlmProvider): number {
  return provider.singleShot ? 1 : AI_POLICY.maxAttempts;
}

/** Manual mode: tell the student why the pasted reply was not usable instead of a generic failure. */
export function pastedReplyError(issues: string[]): ServiceError {
  const detail = issues.length ? ` (${issues.slice(0, 3).join("; ")})` : "";
  return new ServiceError(
    "INVALID",
    `Claude's reply could not be used${detail}. Copy the prompt again, paste it into a new Claude chat, and paste back the complete reply.`,
  );
}

/** Manual mode costs nothing, so it has no daily budget. */
function isManual(provider: LlmProvider): boolean {
  return provider.name === MANUAL_PROVIDER;
}

// ───────────── Prompt versions ─────────────

/** Upsert the code-defined prompts; refuse to silently change the text behind an existing id. */
export async function syncPromptVersions(db: Db) {
  for (const p of Object.values(PROMPTS)) {
    const contentHash = promptHash(p.text);
    const existing = await db.promptVersion.findUnique({ where: { id: p.id } });
    if (existing && existing.contentHash !== contentHash) {
      throw new Error(`Prompt ${p.id} changed without a version bump. Add a new prompt id instead of editing it.`);
    }
    if (!existing) {
      await db.promptVersion.create({
        data: { id: p.id, feature: p.feature, version: p.version, outputSchema: p.outputSchema, contentHash, systemPrompt: p.text },
      });
    }
  }
}

// ───────────── Usage & budget ─────────────

export async function logUsage(
  db: DbOrTx,
  entry: {
    studentId: string;
    feature: AIFeature;
    provider: LlmProvider;
    model?: string;
    promptVersionId: string;
    writingSubmissionId?: string;
    attempt: number;
    status: AIUsageStatus;
    usage?: { inputTokens: number; outputTokens: number; cacheReadTokens: number };
    latencyMs?: number;
    errorMessage?: string;
    day: string;
  },
) {
  await db.aIUsageLog.create({
    data: {
      studentId: entry.studentId,
      feature: entry.feature,
      provider: entry.provider.name,
      model: entry.model ?? entry.provider.model,
      promptVersionId: entry.promptVersionId,
      writingSubmissionId: entry.writingSubmissionId,
      attempt: entry.attempt,
      status: entry.status,
      inputTokens: entry.usage?.inputTokens ?? 0,
      outputTokens: entry.usage?.outputTokens ?? 0,
      cacheReadTokens: entry.usage?.cacheReadTokens ?? 0,
      latencyMs: entry.latencyMs ?? 0,
      errorMessage: entry.errorMessage?.slice(0, 1000),
      localDay: entry.day,
    },
  });
}

/** Runs started today (attempt 1 only), so a retry never consumes extra budget. */
export async function aiUsageToday(db: DbOrTx, student: StudentCtx, now = new Date()) {
  const day = localDay(now, student.timezone);
  const count = (feature: AIFeature) => db.aIUsageLog.count({ where: { studentId: student.id, feature, localDay: day, attempt: 1 } });
  const [evaluations, revisionChecks, openChecks] = await Promise.all([
    count("WRITING_EVALUATION"),
    count("REVISION_CHECK"),
    count("OPEN_PRODUCTION"),
  ]);
  return {
    evaluations,
    evaluationsLimit: AI_POLICY.evaluationsPerDay,
    revisionChecks,
    revisionChecksLimit: AI_POLICY.revisionChecksPerDay,
    openChecks,
    openChecksLimit: AI_POLICY.openChecksPerDay,
  };
}

// ───────────── Evaluation ─────────────

export type CatalogueEntry = { title: string; category: MistakeCategory; subcategory: string; skillId: string };

/** Known mistake patterns from the exercise bank, so AI findings merge with practice findings. */
export async function patternCatalogue(db: DbOrTx): Promise<Map<string, CatalogueEntry>> {
  const rows = await db.exercise.findMany({
    distinct: ["patternKey"],
    select: { patternKey: true, mistakeTitle: true, mistakeCategory: true, mistakeSubcategory: true, skillId: true },
    orderBy: { patternKey: "asc" },
  });
  return new Map(
    rows.map((r) => [r.patternKey, { title: r.mistakeTitle, category: r.mistakeCategory, subcategory: r.mistakeSubcategory, skillId: r.skillId }]),
  );
}

export function buildEvaluationRequest(
  sub: {
    promptSnapshot: string;
    visualSnapshot?: unknown;
    taskType: TaskType;
    context: string;
    response: string;
    wordCount: number;
    timeSpentSec: number | null;
  },
  prompt: { instructions: string; minWords: number; timeMinutes: number; questionType: string },
  catalogue: Map<string, CatalogueEntry>,
) {
  const patterns = [...catalogue.entries()].map(([k, v]) => `- ${k}: ${v.title}`).join("\n");
  return [
    `Task type: ${sub.taskType}`,
    `Question type: ${prompt.questionType}`,
    `Context: ${sub.context === "DIAGNOSTIC" ? "diagnostic essay (full task)" : sub.context === "MOCK" ? "timed mock exam: full task, Task 1 and Task 2 written in one 60-minute window" : "practice"}`,
    `Instructions given to the student: ${prompt.instructions}`,
    `Minimum words: ${prompt.minWords}. Time allowed: ${prompt.timeMinutes} minutes.`,
    `Word count (computed by the application): ${sub.wordCount}.` +
      (sub.timeSpentSec ? ` Time spent: ${Math.round(sub.timeSpentSec / 60)} minutes.` : ""),
    "",
    "<task_prompt>",
    sub.promptSnapshot,
    "</task_prompt>",
    "",
    ...visualBlock(sub.visualSnapshot),
    "<student_response>",
    sub.response,
    "</student_response>",
    "",
    "Known mistake patterns (use the key in patternKey only when the error clearly matches):",
    patterns,
  ].join("\n");
}

/**
 * Task 1: the exact data the student's visual was rendered from, plus computed facts.
 * The examiner checks accuracy against this text instead of estimating values from an image.
 */
function visualBlock(snapshot: unknown): string[] {
  if (!snapshot) return [];
  const parsed = Task1VisualSchema.safeParse(snapshot);
  if (!parsed.success) return ["Visual data: unavailable (judge data accuracy cautiously and say so in the limitations).", ""];
  return [
    "The visual shown to the student was rendered from exactly this data (use it to check every figure and trend he reports):",
    "<visual_data>",
    describeVisual(parsed.data),
    "</visual_data>",
    "",
  ];
}

const PUBLIC_FAILURE = "The AI examiner could not produce a reliable evaluation right now. Your text is saved; please try again later.";

/**
 * Evaluate one stored submission. Idempotent and race-safe: the submission is claimed
 * (AWAITING_EVALUATION → EVALUATING) before the model call and released on failure.
 */
export async function evaluateSubmission(db: Db, student: StudentCtx, submissionId: string, opts: Opts = {}) {
  const now = opts.now ?? new Date();
  const day = localDay(now, student.timezone);
  const sub = await db.writingSubmission.findFirst({
    where: { id: submissionId, studentId: student.id },
    include: { prompt: true },
  });
  if (!sub) throw new ServiceError("NOT_FOUND", "Submission not found");
  if (sub.status === "EVALUATED") throw new ServiceError("CONFLICT", "This text has already been evaluated.");

  const provider = opts.provider ?? getProvider("examiner");
  const usage = await aiUsageToday(db, student, now);
  if (!isManual(provider) && usage.evaluations >= usage.evaluationsLimit) {
    throw new ServiceError("LIMIT", `Daily AI evaluation limit reached (${usage.evaluationsLimit}). Try again tomorrow.`);
  }

  const claimed = await db.writingSubmission.updateMany({
    where: {
      id: sub.id,
      studentId: student.id,
      OR: [
        { status: "AWAITING_EVALUATION" },
        { status: "EVALUATING", evaluationStartedAt: { lt: new Date(now.getTime() - AI_POLICY.staleClaimMs) } },
      ],
    },
    data: { status: "EVALUATING", evaluationStartedAt: now },
  });
  if (claimed.count === 0) throw new ServiceError("CONFLICT", "An evaluation of this text is already in progress.");

  const prompt = PROMPTS.examiner;
  try {
    const catalogue = await patternCatalogue(db);
    const user = buildEvaluationRequest(sub, sub.prompt, catalogue);
    let checked: CheckedEvaluation | null = null;
    let model = provider.model;
    let issues: string[] = [];

    for (let attempt = 1; attempt <= attemptsFor(provider) && !checked; attempt++) {
      const base = { studentId: student.id, feature: "WRITING_EVALUATION" as const, provider, promptVersionId: prompt.id, writingSubmissionId: sub.id, attempt, day };
      try {
        const res = await provider.generateJson({ system: prompt.text, user, schema: WireEvaluationSchema, maxTokens: AI_POLICY.evaluationMaxTokens });
        model = res.model;
        const result = checkEvaluation(res.json, { taskType: sub.taskType, response: sub.response });
        if (result.ok) {
          checked = result.value;
          await logUsage(db, { ...base, model, status: "SUCCESS", usage: res.usage, latencyMs: res.latencyMs });
        } else {
          issues = result.issues;
          await logUsage(db, { ...base, model, status: "INVALID_OUTPUT", usage: res.usage, latencyMs: res.latencyMs, errorMessage: result.issues.join("; ") });
        }
      } catch (e) {
        if (!(e instanceof LlmError)) throw e;
        issues = [e.message];
        const status: AIUsageStatus = e.kind === "REFUSED" ? "REFUSED" : e.kind === "TRUNCATED" ? "INVALID_OUTPUT" : "ERROR";
        await logUsage(db, { ...base, model: e.model, status, usage: e.usage, errorMessage: `${e.kind}: ${e.message}` });
        // Only malformed / truncated output is worth retrying; the SDK already retries transport errors.
        if (e.kind !== "TRUNCATED") break;
      }
    }

    if (!checked) throw isManual(provider) ? pastedReplyError(issues) : new ServiceError("UNAVAILABLE", PUBLIC_FAILURE);
    return await persistEvaluation(db, student, sub, checked, { provider: provider.name, model, promptVersionId: prompt.id, now, day, catalogue });
  } catch (e) {
    await db.writingSubmission.updateMany({
      where: { id: sub.id, status: "EVALUATING" },
      data: { status: "AWAITING_EVALUATION", evaluationStartedAt: null },
    });
    if (e instanceof ServiceError) throw e;
    console.error("evaluateSubmission failed", e);
    throw new ServiceError("UNAVAILABLE", PUBLIC_FAILURE);
  }
}

async function persistEvaluation(
  db: Db,
  student: StudentCtx,
  sub: { id: string; taskType: TaskType },
  ev: CheckedEvaluation,
  meta: { provider: string; model: string; promptVersionId: string; now: Date; day: string; catalogue: Map<string, CatalogueEntry> },
) {
  const band = (c: string) => ev.criteria.find((x) => x.criterion === c)!.band;
  const skills = await db.skill.findMany({ select: { id: true, code: true } });
  const skillId = new Map(skills.map((s) => [s.code, s.id]));

  return db.$transaction(
    async (tx) => {
      const { sentenceFeedback, ...result } = ev;
      const evaluation = await tx.writingEvaluation.create({
        data: {
          submissionId: sub.id,
          studentId: student.id,
          promptVersionId: meta.promptVersionId,
          outputSchema: ev.schemaVersion,
          provider: meta.provider,
          model: meta.model,
          overallBand: ev.overallBand,
          modelOverallBand: ev.modelOverallBand,
          taskBand: band(sub.taskType === "TASK1" ? "TASK_ACHIEVEMENT" : "TASK_RESPONSE"),
          coherenceBand: band("COHERENCE_COHESION"),
          lexicalBand: band("LEXICAL_RESOURCE"),
          grammarBand: band("GRAMMATICAL_RANGE_ACCURACY"),
          result: result as unknown as Prisma.InputJsonValue,
          droppedItems: ev.droppedItems,
          createdAt: meta.now,
        },
      });

      for (const [position, f] of sentenceFeedback.entries()) {
        let mistakeId: string | null = null;
        let patternKey: string | null = null;
        if (f.isError && f.category !== "STYLISTIC_IMPROVEMENT") {
          const known = f.patternKey ? meta.catalogue.get(f.patternKey) : undefined;
          const generic = genericPattern(f.category, sub.taskType);
          patternKey = known ? f.patternKey! : generic.patternKey;
          const mistake = await recordMistake(
            tx,
            student.id,
            known
              ? { patternKey, category: known.category, subcategory: known.subcategory, title: known.title, explanation: f.explanation, explanationUz: f.explanationUz || f.explanation, skillId: known.skillId }
              : {
                  patternKey,
                  category: generic.category,
                  subcategory: f.category.toLowerCase(),
                  title: generic.title,
                  explanation: f.explanation,
                  explanationUz: f.explanationUz || f.explanation,
                  skillId: generic.skillCode ? (skillId.get(generic.skillCode) ?? null) : null,
                  severity: generic.severity,
                },
            { writingSubmissionId: sub.id, originalText: f.original, correctedText: f.corrected ?? f.original },
            meta.now,
          );
          mistakeId = mistake.id;
        }
        await tx.writingFeedback.create({
          data: {
            evaluationId: evaluation.id,
            position,
            original: f.original,
            category: f.category,
            isError: f.isError,
            explanation: f.explanation,
            explanationUz: f.explanationUz,
            corrected: f.corrected,
            alternative: f.alternative,
            practicePrompt: f.practicePrompt,
            patternKey,
            mistakeId,
          },
        });
      }

      // Each criterion band is real evidence for the matching IELTS criterion skill.
      for (const c of ev.criteria) {
        const id = skillId.get(CRITERION_SKILL[c.criterion]);
        if (!id) continue;
        await recordSkillObservation(tx, student.id, id, { score: bandToScore(c.band), difficulty: AI_POLICY.criterionDifficulty, day: meta.day }, meta.now);
      }

      await tx.writingSubmission.update({ where: { id: sub.id }, data: { status: "EVALUATED", evaluationStartedAt: null } });
      return evaluation;
    },
    { timeout: 30_000 },
  );
}

// ───────────── Reading results ─────────────

export async function getEvaluationView(db: Db, studentId: string, submissionId: string) {
  const sub = await db.writingSubmission.findFirst({
    where: { id: submissionId, studentId },
    include: {
      evaluation: {
        include: {
          feedback: {
            orderBy: { position: "asc" },
            include: { revisions: { orderBy: { createdAt: "desc" }, take: 3 } },
          },
        },
      },
    },
  });
  if (!sub) throw new ServiceError("NOT_FOUND", "Submission not found");
  return sub;
}

/** Bands over time for the dashboard (estimates only). */
export async function listEvaluationSummaries(db: Db, studentId: string, take = 5) {
  return db.writingEvaluation.findMany({
    where: { studentId },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, submissionId: true, overallBand: true, createdAt: true, submission: { select: { taskType: true, context: true } } },
  });
}

/** Manual mode: the prompt the student pastes into their own Claude chat to evaluate this submission. */
export async function evaluationManualPrompt(db: Db, student: StudentCtx, submissionId: string): Promise<string> {
  const sub = await db.writingSubmission.findFirst({ where: { id: submissionId, studentId: student.id }, include: { prompt: true } });
  if (!sub) throw new ServiceError("NOT_FOUND", "Submission not found");
  if (sub.status === "EVALUATED") throw new ServiceError("CONFLICT", "This text has already been evaluated.");
  const user = buildEvaluationRequest(sub, sub.prompt, await patternCatalogue(db));
  return buildManualPrompt({ system: PROMPTS.examiner.text, user, schema: WireEvaluationSchema });
}

// ───────────── Revision workflow ─────────────

async function prepareRevision(db: Db, student: StudentCtx, input: { feedbackId: string; revisedText: string }) {
  const revisedText = input.revisedText.trim();
  if (revisedText.length < 3) throw new ServiceError("INVALID", "Write your revised version first.");
  if (revisedText.length > AI_POLICY.maxRevisionChars) throw new ServiceError("INVALID", "The revision is too long.");

  const fb = await db.writingFeedback.findFirst({
    where: { id: input.feedbackId, evaluation: { studentId: student.id } },
    include: { revisions: { where: { verdict: "FIXED" }, take: 1 } },
  });
  if (!fb) throw new ServiceError("NOT_FOUND", "Feedback item not found");
  const user = [
    `Problem category: ${fb.category}`,
    `Identified problem: ${fb.explanation}`,
    "<original_passage>",
    fb.original,
    "</original_passage>",
    "<reference_correction>",
    fb.corrected ?? fb.alternative ?? "(none)",
    "</reference_correction>",
    "<student_revision>",
    revisedText,
    "</student_revision>",
  ].join("\n");
  return { fb, revisedText, user };
}

/** Manual mode: the prompt the student pastes into their own Claude chat to check one revision. */
export async function revisionManualPrompt(db: Db, student: StudentCtx, input: { feedbackId: string; revisedText: string }): Promise<string> {
  const { user } = await prepareRevision(db, student, input);
  return buildManualPrompt({ system: PROMPTS.revision.text, user, schema: WireRevisionSchema });
}

export async function submitRevision(
  db: Db,
  student: StudentCtx,
  input: { feedbackId: string; revisedText: string },
  opts: Opts = {},
) {
  const now = opts.now ?? new Date();
  const day = localDay(now, student.timezone);
  const { fb, revisedText, user } = await prepareRevision(db, student, input);

  const provider = opts.provider ?? getProvider("light");
  const usage = await aiUsageToday(db, student, now);
  if (!isManual(provider) && usage.revisionChecks >= usage.revisionChecksLimit) {
    throw new ServiceError("LIMIT", `Daily revision-check limit reached (${usage.revisionChecksLimit}). Try again tomorrow.`);
  }
  const prompt = PROMPTS.revision;

  let verdict: { verdict: "FIXED" | "PARTIALLY_FIXED" | "NOT_FIXED"; comment: string } | null = null;
  let issues: string[] = [];
  for (let attempt = 1; attempt <= attemptsFor(provider) && !verdict; attempt++) {
    const base = { studentId: student.id, feature: "REVISION_CHECK" as const, provider, promptVersionId: prompt.id, attempt, day };
    try {
      const res = await provider.generateJson({ system: prompt.text, user, schema: WireRevisionSchema, maxTokens: AI_POLICY.revisionMaxTokens });
      const parsed = WireRevisionSchema.safeParse(res.json);
      if (parsed.success && parsed.data.comment.trim()) {
        verdict = { verdict: parsed.data.verdict, comment: parsed.data.comment.trim() };
        await logUsage(db, { ...base, model: res.model, status: "SUCCESS", usage: res.usage, latencyMs: res.latencyMs });
      } else {
        issues = parsed.success ? ["empty comment"] : parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`);
        await logUsage(db, { ...base, model: res.model, status: "INVALID_OUTPUT", usage: res.usage, latencyMs: res.latencyMs, errorMessage: "revision schema mismatch" });
      }
    } catch (e) {
      if (!(e instanceof LlmError)) throw e;
      issues = [e.message];
      await logUsage(db, { ...base, model: e.model, status: e.kind === "REFUSED" ? "REFUSED" : "ERROR", usage: e.usage, errorMessage: `${e.kind}: ${e.message}` });
      if (e.kind !== "TRUNCATED") break;
    }
  }
  if (!verdict) {
    if (isManual(provider)) throw pastedReplyError(issues);
    throw new ServiceError("UNAVAILABLE", "Your revision could not be checked right now. Please try again later.");
  }

  return db.$transaction(async (tx) => {
    const revision = await tx.writingRevision.create({
      data: { feedbackId: fb.id, studentId: student.id, revisedText, verdict: verdict.verdict, comment: verdict.comment, createdAt: now },
    });
    // The first successful fix of an error counts as a correct use of that pattern (moves it toward RESOLVED).
    if (verdict.verdict === "FIXED" && fb.isError && fb.patternKey && fb.revisions.length === 0) {
      await recordPatternSuccess(tx, student.id, fb.patternKey);
    }
    return revision;
  });
}
