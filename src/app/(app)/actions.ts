"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { dismissLanguageSuggestion, setLanguageMode, toStudentCtx, updatePreferences } from "@/server/services/profile";
import { startOrResumeCheckpoint } from "@/server/services/checkpoints";
import { startMockExam, submitMockExam } from "@/server/services/mock-exam";
import { startPracticeSession, submitAnswer, type SubmitResult } from "@/server/services/practice";
import { completeDiagnostic, startOrResumeDiagnostic } from "@/server/services/diagnostic";
import { completeVocabPlanItem, revealCard, submitReview, type VocabRevealDTO } from "@/server/services/vocabulary";
import { submitPracticeWriting } from "@/server/services/writing";
import {
  evaluateSubmission,
  evaluationManualPrompt,
  revisionManualPrompt,
  submitRevision,
} from "@/server/services/examiner";
import { aiMode, MAX_PASTED_REPLY_CHARS, PastedReplyProvider, type LlmProvider } from "@/server/ai";
import { getPlanItemForStudent } from "@/server/services/plan";
import {
  completeCollocationPlanItem,
  revealCollocation,
  submitCollocationReview,
  type CollocationRevealDTO,
} from "@/server/services/collocations";
import { openManualPrompt, submitOpenAttempt, type OpenResultDTO } from "@/server/services/open-production";
import { ServiceError } from "@/server/services/types";
import { ResponseSchema } from "@/domain/evaluate";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof ServiceError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "Invalid input." };
    console.error(e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const Id = z.string().min(1).max(100);

// ───────────── Manual (copy-and-paste) AI mode ─────────────

const PastedReply = z.string().trim().min(2).max(MAX_PASTED_REPLY_CHARS).optional();

/** A pasted reply is accepted only in manual mode, so API-marked results can never be replaced by pasted ones. */
function pastedProvider(pastedReply: string | undefined): LlmProvider | undefined {
  if (pastedReply === undefined) {
    if (aiMode() === "manual") throw new ServiceError("INVALID", "Paste Claude's reply first.");
    return undefined;
  }
  if (aiMode() !== "manual") throw new ServiceError("INVALID", "Pasted replies are only used when the server has no AI key.");
  return new PastedReplyProvider(pastedReply);
}

function requireManual() {
  if (aiMode() !== "manual") throw new ServiceError("INVALID", "Manual mode is not active on this server.");
}

async function ctx() {
  return toStudentCtx(await requireStudent());
}

// ───────────── Plan & practice navigation ─────────────

export async function startPlanItemAction(formData: FormData) {
  const student = await ctx();
  const itemId = Id.parse(formData.get("itemId"));
  const item = await getPlanItemForStudent(db, student.id, itemId);
  if (!item) redirect("/");
  switch (item.activity) {
    case "DIAGNOSTIC":
      await startOrResumeDiagnostic(db, student, item.id);
      redirect("/diagnostic");
    case "VOCAB_SRS":
      redirect(`/vocabulary?planItem=${item.id}`);
    case "WRITING":
      redirect(`/writing?planItem=${item.id}`);
    case "COLLOCATION_SRS":
      redirect(`/collocations?planItem=${item.id}`);
    case "SENTENCE_GYM":
      redirect(`/gym?planItem=${item.id}`);
    case "PARAGRAPH":
      redirect(`/paragraphs?planItem=${item.id}`);
    case "CHECKPOINT":
      await startOrResumeCheckpoint(db, student, item.id);
      redirect("/checkpoint");
    case "MOCK_EXAM":
      redirect(`/mock?planItem=${item.id}`);
    case "MISTAKE_REVIEW": {
      if (!item.patternKey) redirect("/mistakes");
      const sessionId = await startPracticeSession(db, student, { target: { kind: "pattern", patternKey: item.patternKey }, planItemId: item.id });
      redirect(`/practice/${sessionId}`);
    }
    default: {
      if (!item.skill) redirect("/practice");
      const sessionId = await startPracticeSession(db, student, { target: { kind: "skill", skillCode: item.skill.code }, planItemId: item.id });
      redirect(`/practice/${sessionId}`);
    }
  }
}

export async function startSkillPracticeAction(formData: FormData) {
  const student = await ctx();
  const skillCode = z.string().max(100).parse(formData.get("skillCode"));
  const sessionId = await startPracticeSession(db, student, { target: { kind: "skill", skillCode } });
  redirect(`/practice/${sessionId}`);
}

export async function startMistakeReviewAction(formData: FormData) {
  const student = await ctx();
  const patternKey = z.string().max(200).parse(formData.get("patternKey"));
  const sessionId = await startPracticeSession(db, student, { target: { kind: "pattern", patternKey } });
  redirect(`/practice/${sessionId}`);
}

const SubmitSchema = z.object({
  sessionId: Id,
  exerciseId: Id,
  response: ResponseSchema,
  timeSpentMs: z.number().int().min(0).max(3_600_000).optional(),
});

export async function submitAnswerAction(input: z.input<typeof SubmitSchema>): Promise<ActionResult<SubmitResult>> {
  return run(async () => {
    const student = await ctx();
    const result = await submitAnswer(db, student, SubmitSchema.parse(input));
    revalidatePath("/", "layout");
    return result;
  });
}

// ───────────── Diagnostic ─────────────

export async function startDiagnosticAction() {
  const student = await ctx();
  await startOrResumeDiagnostic(db, student);
  redirect("/diagnostic");
}

const CompleteDiagnosticSchema = z.object({
  assessmentId: Id,
  writing: z.string().max(8000),
  timeSpentSec: z.number().int().min(0).max(86_400).optional(),
});

export async function completeDiagnosticAction(input: z.input<typeof CompleteDiagnosticSchema>): Promise<ActionResult<null>> {
  return run(async () => {
    const student = await ctx();
    await completeDiagnostic(db, student, CompleteDiagnosticSchema.parse(input));
    revalidatePath("/", "layout");
    return null;
  });
}

// ───────────── Vocabulary ─────────────

const RevealSchema = z.object({ itemId: Id, response: z.string().max(100) });

export async function revealCardAction(input: z.input<typeof RevealSchema>): Promise<ActionResult<VocabRevealDTO>> {
  return run(async () => revealCard(db, await ctx(), RevealSchema.parse(input)));
}

const ReviewSchema = RevealSchema.extend({ quality: z.enum(["AGAIN", "DIFFICULT", "GOOD", "EASY"]) });

export async function submitReviewAction(input: z.input<typeof ReviewSchema>): Promise<ActionResult<{ dueAt: Date }>> {
  return run(async () => {
    const r = await submitReview(db, await ctx(), ReviewSchema.parse(input));
    return { dueAt: r.dueAt };
  });
}

export async function completeVocabPlanItemAction(planItemId: string): Promise<ActionResult<null>> {
  return run(async () => {
    await completeVocabPlanItem(db, await ctx(), Id.parse(planItemId));
    revalidatePath("/", "layout");
    return null;
  });
}

// ───────────── Collocation SRS ─────────────

const CollRevealSchema = z.object({ collocationId: Id, response: z.string().max(100) });

export async function revealCollocationAction(input: z.input<typeof CollRevealSchema>): Promise<ActionResult<CollocationRevealDTO>> {
  return run(async () => {
    await ctx();
    return revealCollocation(db, CollRevealSchema.parse(input));
  });
}

const CollReviewSchema = CollRevealSchema.extend({ quality: z.enum(["AGAIN", "DIFFICULT", "GOOD", "EASY"]) });

export async function submitCollocationReviewAction(input: z.input<typeof CollReviewSchema>): Promise<ActionResult<{ dueAt: Date }>> {
  return run(async () => {
    const r = await submitCollocationReview(db, await ctx(), CollReviewSchema.parse(input));
    return { dueAt: r.dueAt };
  });
}

export async function completeCollocationPlanItemAction(planItemId: string): Promise<ActionResult<null>> {
  return run(async () => {
    await completeCollocationPlanItem(db, await ctx(), Id.parse(planItemId));
    revalidatePath("/", "layout");
    return null;
  });
}

// ───────────── Sentence Gym & Paragraph Lab ─────────────

const OpenSchema = z.object({ taskId: Id, response: z.string().max(2000), planItemId: Id.optional(), pastedReply: PastedReply });

export async function openManualPromptAction(input: z.input<typeof OpenSchema>): Promise<ActionResult<string>> {
  return run(async () => {
    requireManual();
    const { taskId, response, planItemId } = OpenSchema.parse(input);
    return openManualPrompt(db, await ctx(), { taskId, response, planItemId });
  });
}

export async function submitOpenAttemptAction(input: z.input<typeof OpenSchema>): Promise<ActionResult<OpenResultDTO>> {
  return run(async () => {
    const { pastedReply, ...rest } = OpenSchema.parse(input);
    const result = await submitOpenAttempt(db, await ctx(), rest, { provider: pastedProvider(pastedReply) });
    revalidatePath("/", "layout");
    return result;
  });
}

// ───────────── Writing ─────────────

const WritingSchema = z.object({
  promptId: Id,
  response: z.string().max(8000),
  timeSpentSec: z.number().int().min(0).max(86_400).optional(),
  planItemId: Id.optional(),
});

export async function submitWritingAction(input: z.input<typeof WritingSchema>): Promise<ActionResult<{ id: string; wordCount: number }>> {
  return run(async () => {
    const sub = await submitPracticeWriting(db, await ctx(), WritingSchema.parse(input));
    revalidatePath("/", "layout");
    return { id: sub.id, wordCount: sub.wordCount };
  });
}

// ───────────── AI Writing Examiner ─────────────

export async function evaluationManualPromptAction(submissionId: string): Promise<ActionResult<string>> {
  return run(async () => {
    requireManual();
    return evaluationManualPrompt(db, await ctx(), Id.parse(submissionId));
  });
}

export async function evaluateSubmissionAction(submissionId: string, pastedReply?: string): Promise<ActionResult<{ overallBand: number }>> {
  return run(async () => {
    const provider = pastedProvider(PastedReply.parse(pastedReply));
    const evaluation = await evaluateSubmission(db, await ctx(), Id.parse(submissionId), { provider });
    revalidatePath("/", "layout");
    return { overallBand: Number(evaluation.overallBand) };
  });
}

const RevisionSchema = z.object({ feedbackId: Id, revisedText: z.string().max(1000), pastedReply: PastedReply });

export async function revisionManualPromptAction(input: z.input<typeof RevisionSchema>): Promise<ActionResult<string>> {
  return run(async () => {
    requireManual();
    const { feedbackId, revisedText } = RevisionSchema.parse(input);
    return revisionManualPrompt(db, await ctx(), { feedbackId, revisedText });
  });
}

export async function submitRevisionAction(
  input: z.input<typeof RevisionSchema>,
): Promise<ActionResult<{ verdict: "FIXED" | "PARTIALLY_FIXED" | "NOT_FIXED"; comment: string }>> {
  return run(async () => {
    const { pastedReply, ...rest } = RevisionSchema.parse(input);
    const rev = await submitRevision(db, await ctx(), rest, { provider: pastedProvider(pastedReply) });
    revalidatePath("/", "layout");
    return { verdict: rev.verdict, comment: rev.comment };
  });
}

// ───────────── Checkpoints & mock exams ─────────────

export async function startCheckpointAction() {
  await startOrResumeCheckpoint(db, await ctx());
  redirect("/checkpoint");
}

export async function startMockExamAction(formData: FormData) {
  const planItem = formData.get("planItemId");
  const mock = await startMockExam(db, await ctx(), { planItemId: typeof planItem === "string" && planItem ? Id.parse(planItem) : undefined });
  redirect(`/mock/${mock.id}`);
}

const MockSubmitSchema = z.object({
  mockId: Id,
  task1: z.string().max(8000),
  task2: z.string().max(8000),
  task1Sec: z.number().int().min(0).max(86_400).optional(),
  task2Sec: z.number().int().min(0).max(86_400).optional(),
});

export async function submitMockExamAction(input: z.input<typeof MockSubmitSchema>): Promise<ActionResult<{ id: string; overtimeSec: number }>> {
  return run(async () => {
    const res = await submitMockExam(db, await ctx(), MockSubmitSchema.parse(input));
    revalidatePath("/", "layout");
    return { id: res.id, overtimeSec: res.overtimeSec };
  });
}

// ───────────── Language mode suggestion ─────────────

const ModeSchema = z.enum(["BILINGUAL", "ENGLISH_DOMINANT", "IMMERSION"]);

export async function acceptLanguageModeAction(formData: FormData) {
  const student = await ctx();
  await setLanguageMode(db, student.id, ModeSchema.parse(formData.get("mode")));
  revalidatePath("/", "layout");
}

export async function dismissLanguageSuggestionAction() {
  const student = await ctx();
  await dismissLanguageSuggestion(db, student.id);
  revalidatePath("/", "layout");
}

// ───────────── Settings ─────────────

const PrefsSchema = z.object({
  languageMode: z.enum(["BILINGUAL", "ENGLISH_DOMINANT", "IMMERSION"]),
  dailyMinutes: z.coerce.number().int().min(30).max(180),
});

export type PrefsState = { error: string | null; saved: boolean };

export async function updatePreferencesAction(_prev: PrefsState, formData: FormData): Promise<PrefsState> {
  const student = await requireStudent();
  const parsed = PrefsSchema.safeParse({ languageMode: formData.get("languageMode"), dailyMinutes: formData.get("dailyMinutes") });
  if (!parsed.success) return { error: "Choose a language mode and a daily time between 30 and 180 minutes.", saved: false };
  await updatePreferences(db, student.id, parsed.data);
  revalidatePath("/", "layout");
  return { error: null, saved: true };
}
