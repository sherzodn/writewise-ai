import type { Db } from "@/server/db";
import type { OpenTaskKind as DbOpenTaskKind, Prisma } from "@/generated/prisma/client";
import {
  checkOpenEvaluation,
  countWords,
  GYM_KINDS,
  openTasksForMinutes,
  precheckOpenResponse,
  selectOpenTask,
  WireOpenSchema,
  type CheckedOpenEvaluation,
  type OpenHistory,
  type OpenTaskKind,
  type RubricItem,
} from "@/domain/open-production";
import { genericPattern } from "@/domain/writing-evaluation";
import { recentMean } from "@/domain/mastery";
import { localDay } from "@/domain/dates";
import { aiMode, buildManualPrompt, getProvider, LlmError, MANUAL_PROVIDER, PROMPTS, type LlmProvider } from "@/server/ai";
import { AI_POLICY, aiUsageToday, attemptsFor, logUsage, pastedReplyError, patternCatalogue, type CatalogueEntry } from "./examiner";
import { recordMistake } from "./mistakes";
import { recordSkillObservation } from "./skills";
import { ServiceError, type StudentCtx } from "./types";

export type OpenArea = "gym" | "lab";

export const AREA_KINDS: Record<OpenArea, OpenTaskKind[]> = { gym: GYM_KINDS, lab: ["PARAGRAPH"] };

const MAX_OPEN_CHARS = 2_000;

/** What the student sees BEFORE answering: no model answers, variations or weaknesses. */
export interface OpenTaskDTO {
  id: string;
  kind: OpenTaskKind;
  skillName: string;
  difficulty: number;
  estimatedSeconds: number;
  objective: string;
  instructions: string;
  instructionsUz: string | null;
  prompt: string;
  inputs: string[];
  minWords: number;
  maxWords: number;
  maxSentences: number | null;
  rubric: { id: string; label: string; description: string }[];
  /** One form per required group, as a hint ("Use: pose a threat"). */
  mustUse: string[];
}

export interface OpenResultDTO {
  attemptId: string;
  verdict: CheckedOpenEvaluation["verdict"];
  score: number;
  ratings: CheckedOpenEvaluation["ratings"];
  errors: (Omit<CheckedOpenEvaluation["errors"][number], "explanationUz"> & { explanationUz: string | null })[];
  feedback: string;
  feedbackUz: string | null;
  improvedVersion: string | null;
  /** Revealed only after the attempt is stored. */
  modelAnswers: string[];
  acceptableVariations: string[];
  planItemDone: boolean;
}

/** Sentence Gym / Paragraph Lab need a configured AI provider and published tasks. */
export async function openAvailability(db: Db) {
  if (aiMode() === "off") return { gym: false, lab: false };
  const [gym, lab] = await Promise.all([
    db.openTask.count({ where: { kind: { in: AREA_KINDS.gym as DbOpenTaskKind[] } } }),
    db.openTask.count({ where: { kind: "PARAGRAPH" } }),
  ]);
  return { gym: gym > 0, lab: lab > 0 };
}

function toDTO(
  t: Prisma.OpenTaskGetPayload<{ include: { skill: true } }>,
  student: StudentCtx,
): OpenTaskDTO {
  return {
    id: t.id,
    kind: t.kind,
    skillName: t.skill.name,
    difficulty: t.difficulty,
    estimatedSeconds: t.estimatedSeconds,
    objective: t.objective,
    instructions: t.instructions,
    instructionsUz: student.languageMode === "IMMERSION" ? null : t.instructionsUz,
    prompt: t.prompt,
    inputs: t.inputs,
    minWords: t.minWords,
    maxWords: t.maxWords,
    maxSentences: t.maxSentences,
    rubric: (t.rubric as unknown as RubricItem[]).map(({ id, label, description }) => ({ id, label, description })),
    mustUse: (t.requiredAny as string[][]).map((g) => g[0]),
  };
}

/** The next task for the student, chosen deterministically from evidence and history. */
export async function nextOpenTask(
  db: Db,
  student: StudentCtx,
  area: OpenArea,
  opts: { phraseFunction?: string; now?: Date } = {},
): Promise<OpenTaskDTO | null> {
  const now = opts.now ?? new Date();
  const where: Prisma.OpenTaskWhereInput = { kind: { in: AREA_KINDS[area] as DbOpenTaskKind[] } };
  if (opts.phraseFunction) where.phraseFunction = opts.phraseFunction;
  const [tasks, attempts, skills, vocab, colls] = await Promise.all([
    db.openTask.findMany({ where, include: { skill: true } }),
    db.openTaskAttempt.findMany({
      where: { studentId: student.id, task: where },
      select: { taskId: true, createdAt: true, task: { select: { kind: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.studentSkill.findMany({ where: { studentId: student.id } }),
    db.studentVocabulary.findMany({ where: { studentId: student.id }, select: { vocabularyItemId: true } }),
    db.studentCollocation.findMany({ where: { studentId: student.id }, select: { collocationId: true } }),
  ]);
  const history = new Map<string, OpenHistory>();
  for (const a of attempts) {
    const h = history.get(a.taskId);
    if (h) h.count += 1;
    else history.set(a.taskId, { count: 1, lastAt: a.createdAt });
  }
  const skillById = new Map(skills.map((s) => [s.skillId, s]));
  const deck = new Set([...vocab.map((v) => v.vocabularyItemId), ...colls.map((c) => c.collocationId)]);
  const pick = selectOpenTask(
    tasks.map((t) => {
      const st = skillById.get(t.skillId);
      return {
        id: t.id,
        kind: t.kind,
        difficulty: t.difficulty,
        skill: { evidenceCount: st?.evidenceCount ?? 0, recentMean: st ? recentMean(st.recentScores) : null },
        inDeck: Boolean((t.vocabularyItemId && deck.has(t.vocabularyItemId)) || (t.collocationId && deck.has(t.collocationId))),
      };
    }),
    history,
    now,
    attempts[0]?.task.kind ?? null,
  );
  const task = pick && tasks.find((t) => t.id === pick.id);
  return task ? toDTO(task, student) : null;
}

/** How many tasks complete today's plan block for this area. */
export async function planBlockTarget(db: Db, area: OpenArea, minutes: number) {
  const agg = await db.openTask.aggregate({ where: { kind: { in: AREA_KINDS[area] as DbOpenTaskKind[] } }, _avg: { estimatedSeconds: true } });
  return openTasksForMinutes(minutes, agg._avg.estimatedSeconds ?? 150);
}

export async function planBlockProgress(db: Db, student: StudentCtx, planItemId: string) {
  const item = await db.dailyPlanItem.findFirst({
    where: { id: planItemId, plan: { studentId: student.id }, activity: { in: ["SENTENCE_GYM", "PARAGRAPH"] } },
  });
  if (!item) return null;
  const area: OpenArea = item.activity === "PARAGRAPH" ? "lab" : "gym";
  const [done, target] = await Promise.all([
    db.openTaskAttempt.count({ where: { studentId: student.id, dailyPlanItemId: item.id } }),
    planBlockTarget(db, area, item.minutes),
  ]);
  return { item, area, done, target };
}

function buildOpenRequest(
  task: { kind: string; instructions: string; prompt: string; inputs: string[]; minWords: number; maxWords: number; maxSentences: number | null; modelAnswers: string[]; acceptableVariations: string[]; commonWeaknesses: string[]; requiredAny: unknown },
  rubric: RubricItem[],
  response: string,
  catalogue: Map<string, CatalogueEntry>,
  /** False for manual prompts: the student sees that text, and model answers stay hidden until after the attempt. */
  includeReference = true,
) {
  const required = (task.requiredAny as string[][]).map((g) => g.join(" / "));
  return [
    `Task kind: ${task.kind}`,
    `Instructions given to the student: ${task.instructions}`,
    `Length: ${task.minWords}–${task.maxWords} words${task.maxSentences ? `, at most ${task.maxSentences} sentence(s)` : ""}. Word count (computed by the application): ${countWords(response)}.`,
    ...(required.length ? [`Required (checked by the application): ${required.join("; ")}`] : []),
    "",
    "<task>",
    task.prompt,
    ...task.inputs.map((i) => `- ${i}`),
    "</task>",
    "",
    "<rubric>",
    ...rubric.map((r) => `- ${r.id}: ${r.label} — ${r.description}`),
    "</rubric>",
    "",
    ...(includeReference
      ? [
          "<reference_answer>",
          task.modelAnswers[0],
          "</reference_answer>",
          `Also acceptable: ${task.acceptableVariations.join("; ") || "any accurate, natural answer"}`,
        ]
      : ["<reference_answer>(not provided: judge the answer against the rubric alone)</reference_answer>"]),
    `Typical weaknesses to look for: ${task.commonWeaknesses.join("; ")}`,
    "",
    "<student_answer>",
    response,
    "</student_answer>",
    "",
    "Known mistake patterns (use the key in patternKey only when the error clearly matches):",
    [...catalogue.entries()].map(([k, v]) => `- ${k}: ${v.title}`).join("\n"),
  ].join("\n");
}

const PUBLIC_FAILURE = "Your answer could not be marked right now. It has not been saved; please try again in a moment.";

/** Shared by API and manual marking: pre-check (no AI, no budget) and plan-item ownership. */
async function prepareOpenAttempt(db: Db, student: StudentCtx, input: { taskId: string; response: string; planItemId?: string }) {
  const response = input.response.trim();
  if (response.length > MAX_OPEN_CHARS) throw new ServiceError("INVALID", "Your answer is too long.");

  const task = await db.openTask.findUnique({ where: { id: input.taskId } });
  if (!task) throw new ServiceError("NOT_FOUND", "Task not found");
  const issues = precheckOpenResponse({ ...task, requiredAny: task.requiredAny as string[][] }, response);
  if (issues.length) throw new ServiceError("INVALID", issues.join(" "));

  let planItemId: string | null = null;
  if (input.planItemId) {
    const progress = await planBlockProgress(db, student, input.planItemId);
    if (!progress) throw new ServiceError("NOT_FOUND", "Plan item not found");
    if (!AREA_KINDS[progress.area].includes(task.kind)) throw new ServiceError("INVALID", "This task does not belong to that plan item.");
    planItemId = progress.item.id;
  }

  return { task, response, planItemId, rubric: task.rubric as unknown as RubricItem[] };
}

/** Manual mode: the prompt the student pastes into their own Claude chat (pre-check first; no model answer inside). */
export async function openManualPrompt(db: Db, student: StudentCtx, input: { taskId: string; response: string; planItemId?: string }): Promise<string> {
  const { task, response, rubric } = await prepareOpenAttempt(db, student, input);
  const user = buildOpenRequest(task, rubric, response, await patternCatalogue(db), false);
  return buildManualPrompt({ system: PROMPTS.open.text, user, schema: WireOpenSchema });
}

/** Mark one open answer with the AI, then store it and feed the skill profile and Mistake Bank. */
export async function submitOpenAttempt(
  db: Db,
  student: StudentCtx,
  input: { taskId: string; response: string; planItemId?: string },
  opts: { provider?: LlmProvider; now?: Date } = {},
): Promise<OpenResultDTO> {
  const now = opts.now ?? new Date();
  const day = localDay(now, student.timezone);
  const { task, response, planItemId, rubric } = await prepareOpenAttempt(db, student, input);

  const provider = opts.provider ?? getProvider("light");
  const manual = provider.name === MANUAL_PROVIDER;
  const usage = await aiUsageToday(db, student, now);
  if (!manual && usage.openChecks >= usage.openChecksLimit) {
    throw new ServiceError("LIMIT", `Daily AI marking limit reached (${usage.openChecksLimit}). Closed practice is still available today.`);
  }

  const prompt = PROMPTS.open;
  const catalogue = await patternCatalogue(db);
  const user = buildOpenRequest(task, rubric, response, catalogue, !manual);

  let checked: CheckedOpenEvaluation | null = null;
  let model = provider.model;
  let issues: string[] = [];
  for (let attempt = 1; attempt <= attemptsFor(provider) && !checked; attempt++) {
    const base = { studentId: student.id, feature: "OPEN_PRODUCTION" as const, provider, promptVersionId: prompt.id, attempt, day };
    try {
      const res = await provider.generateJson({ system: prompt.text, user, schema: WireOpenSchema, maxTokens: AI_POLICY.openMaxTokens });
      model = res.model;
      const result = checkOpenEvaluation(res.json, { rubric, response });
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
      const status = e.kind === "REFUSED" ? "REFUSED" : e.kind === "TRUNCATED" ? "INVALID_OUTPUT" : "ERROR";
      await logUsage(db, { ...base, model: e.model, status, usage: e.usage, errorMessage: `${e.kind}: ${e.message}` });
      if (e.kind !== "TRUNCATED") break;
    }
  }
  if (!checked) throw manual ? pastedReplyError(issues) : new ServiceError("UNAVAILABLE", PUBLIC_FAILURE);
  const ev = checked;

  const skills = await db.skill.findMany({ select: { id: true, code: true } });
  const skillIdByCode = new Map(skills.map((s) => [s.code, s.id]));

  const { attempt, planItemDone } = await db.$transaction(
    async (tx) => {
      const attempt = await tx.openTaskAttempt.create({
        data: {
          studentId: student.id,
          taskId: task.id,
          response,
          wordCount: countWords(response),
          verdict: ev.verdict,
          score: ev.score,
          result: ev as unknown as Prisma.InputJsonValue,
          droppedItems: ev.droppedItems,
          promptVersionId: prompt.id,
          provider: provider.name,
          model,
          dailyPlanItemId: planItemId,
          localDay: day,
          createdAt: now,
        },
      });
      for (const e of ev.errors) {
        const known = e.patternKey ? catalogue.get(e.patternKey) : undefined;
        const generic = genericPattern(e.category, "TASK2");
        await recordMistake(
          tx,
          student.id,
          known
            ? { patternKey: e.patternKey!, category: known.category, subcategory: known.subcategory, title: known.title, explanation: e.explanation, explanationUz: e.explanationUz || e.explanation, skillId: known.skillId }
            : {
                patternKey: generic.patternKey,
                category: generic.category,
                subcategory: e.category.toLowerCase(),
                title: generic.title,
                explanation: e.explanation,
                explanationUz: e.explanationUz || e.explanation,
                skillId: generic.skillCode ? (skillIdByCode.get(generic.skillCode) ?? null) : null,
                severity: generic.severity,
              },
          { openTaskAttemptId: attempt.id, originalText: e.original, correctedText: e.corrected },
          now,
        );
      }
      // Open production is stronger evidence than recognition: it uses the task's own difficulty.
      await recordSkillObservation(tx, student.id, task.skillId, { score: ev.score, difficulty: task.difficulty, day }, now);

      let planItemDone = false;
      if (planItemId) {
        const item = await tx.dailyPlanItem.findUniqueOrThrow({ where: { id: planItemId } });
        const done = await tx.openTaskAttempt.count({ where: { dailyPlanItemId: planItemId } });
        const target = openTasksForMinutes(
          item.minutes,
          (await tx.openTask.aggregate({ where: { kind: { in: AREA_KINDS[item.activity === "PARAGRAPH" ? "lab" : "gym"] as DbOpenTaskKind[] } }, _avg: { estimatedSeconds: true } }))._avg.estimatedSeconds ?? 150,
        );
        if (done >= target && item.status !== "DONE") {
          await tx.dailyPlanItem.update({ where: { id: item.id }, data: { status: "DONE", completedAt: now } });
          planItemDone = true;
        }
      }
      return { attempt, planItemDone };
    },
    { timeout: 30_000 },
  );

  const showUz = student.languageMode !== "IMMERSION";
  return {
    attemptId: attempt.id,
    verdict: ev.verdict,
    score: ev.score,
    ratings: ev.ratings,
    errors: ev.errors.map((e) => ({ ...e, explanationUz: showUz ? e.explanationUz : null })),
    feedback: ev.feedback,
    feedbackUz: showUz ? ev.feedbackUz : null,
    improvedVersion: ev.improvedVersion,
    modelAnswers: task.modelAnswers,
    acceptableVariations: task.acceptableVariations,
    planItemDone,
  };
}

export async function listOpenAttempts(db: Db, studentId: string, area: OpenArea, take = 10) {
  return db.openTaskAttempt.findMany({
    where: { studentId, task: { kind: { in: AREA_KINDS[area] as DbOpenTaskKind[] } } },
    orderBy: { createdAt: "desc" },
    take,
    include: { task: { select: { prompt: true, kind: true, objective: true } } },
  });
}
