import { z } from "zod";
import { AnswerKeySchema } from "@/domain/evaluate";
import { Task1VisualSchema } from "@/domain/task1-visual";
import { precheckOpenResponse } from "@/domain/open-production";

export const CefrSchema = z.enum(["A2", "B1", "B2", "C1"]);
export const MistakeCategorySchema = z.enum([
  "GRAMMAR",
  "VOCABULARY",
  "COLLOCATION",
  "SENTENCE_STRUCTURE",
  "PUNCTUATION",
  "COHERENCE",
  "TASK_RESPONSE",
  "TASK_ACHIEVEMENT",
]);

export const SkillContentSchema = z.object({
  code: z.string().regex(/^[a-z_]+\.[a-z_]+$/),
  category: z.enum(["GRAMMAR", "VOCABULARY", "COLLOCATION", "SENTENCE", "PARAGRAPH", "IELTS_CRITERION"]),
  name: z.string().min(2),
  nameUz: z.string().min(2),
  description: z.string().min(10),
  ieltsImportance: z.number().min(0).max(1),
  prerequisiteWeight: z.number().min(0).max(1),
  sortOrder: z.number().int(),
  practiceEnabled: z.boolean(),
});
export type SkillContent = z.infer<typeof SkillContentSchema>;

export const ExerciseContentSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    skillCode: z.string(),
    subskill: z.string().min(2),
    type: z.enum(["MULTIPLE_CHOICE", "GAP_FILL", "ERROR_CORRECTION"]),
    cefr: CefrSchema,
    difficulty: z.number().int().min(1).max(5),
    ieltsRelevance: z.string().min(5),
    estimatedSeconds: z.number().int().min(15).max(600),
    objective: z.string().min(10),
    instructions: z.string().min(5),
    instructionsUz: z.string().min(5),
    prompt: z.string().min(5),
    options: z.array(z.string().min(1)).min(2).max(6).optional(),
    answer: AnswerKeySchema,
    explanation: z.string().min(10),
    explanationUz: z.string().min(10),
    distractorRationale: z.array(z.string()).optional(),
    tags: z.array(z.string()),
    groupKey: z.string().min(2),
    mistakeCategory: MistakeCategorySchema,
    mistakeSubcategory: z.string().min(2),
    patternKey: z.string().regex(/^[a-z_]+\.[a-z_]+\.[a-z_]+$/),
    mistakeTitle: z.string().min(5),
    isDiagnostic: z.boolean(),
    collocationId: z.string().optional(),
  })
  .superRefine((ex, ctx) => {
    if (ex.type === "MULTIPLE_CHOICE") {
      if (!ex.options) ctx.addIssue({ code: "custom", message: `${ex.id}: MC needs options` });
      if (!("correctIndex" in ex.answer)) ctx.addIssue({ code: "custom", message: `${ex.id}: MC needs correctIndex` });
      else if (ex.options && ex.answer.correctIndex >= ex.options.length)
        ctx.addIssue({ code: "custom", message: `${ex.id}: correctIndex out of range` });
      if (ex.options && new Set(ex.options).size !== ex.options.length)
        ctx.addIssue({ code: "custom", message: `${ex.id}: duplicate options` });
      if (ex.distractorRationale && ex.options && ex.distractorRationale.length !== ex.options.length)
        ctx.addIssue({ code: "custom", message: `${ex.id}: distractorRationale must align with options` });
    } else {
      if (!("accepted" in ex.answer)) ctx.addIssue({ code: "custom", message: `${ex.id}: text item needs accepted answers` });
      if (ex.options) ctx.addIssue({ code: "custom", message: `${ex.id}: text item must not have options` });
    }
    if (ex.type === "GAP_FILL" && !ex.prompt.includes("___"))
      ctx.addIssue({ code: "custom", message: `${ex.id}: gap fill prompt needs ___` });
    if (ex.type === "MULTIPLE_CHOICE" && !ex.prompt.includes("___") && !ex.prompt.includes("?") && !ex.prompt.includes(":"))
      ctx.addIssue({ code: "custom", message: `${ex.id}: MC prompt needs a gap or a question` });
  });
export type ExerciseContent = z.infer<typeof ExerciseContentSchema>;

export const CollocationContentSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    phrase: z.string().min(3),
    pattern: z.string().min(3),
    meaning: z.string().min(5),
    uzbek: z.string().min(2),
    example: z.string().min(10),
    gappedExample: z.string().includes("_____"),
    acceptedAnswers: z.array(z.string().min(2)).min(1),
    wrongAlternatives: z.array(z.string()).min(1),
    topicTags: z.array(z.string()),
  })
  .superRefine((c, ctx) => {
    // The first accepted answer must reproduce the full example exactly.
    if (c.gappedExample.replace("_____", c.acceptedAnswers[0]) !== c.example)
      ctx.addIssue({ code: "custom", message: `${c.id}: example and gappedExample are inconsistent` });
    const wrong = new Set(c.wrongAlternatives.map((w) => w.toLowerCase()));
    if (c.acceptedAnswers.some((a) => wrong.has(a.toLowerCase())))
      ctx.addIssue({ code: "custom", message: `${c.id}: an accepted answer is listed as wrong` });
  });
export type CollocationContent = z.infer<typeof CollocationContentSchema>;

export const VocabularyContentSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    headword: z.string().min(2),
    partOfSpeech: z.string(),
    cefr: CefrSchema,
    uzbek: z.string().min(2),
    definition: z.string().min(10),
    ipa: z.string().optional(),
    example: z.string().min(10),
    gappedExample: z.string().includes("_____"),
    acceptedForms: z.array(z.string().min(2)).min(1),
    wordFamily: z.array(z.string()),
    synonyms: z.array(z.object({ word: z.string(), note: z.string() })),
    antonyms: z.array(z.string()),
    collocations: z.array(z.string()).min(1),
    commonErrors: z.array(z.string()),
    topicTags: z.array(z.string()),
  })
  .superRefine((v, ctx) => {
    // The full example must be the gapped example with one accepted form filled in.
    const ok = v.acceptedForms.some((f) => v.gappedExample.replace("_____", f) === v.example);
    if (!ok) ctx.addIssue({ code: "custom", message: `${v.id}: example and gappedExample are inconsistent` });
  });
export type VocabularyContent = z.infer<typeof VocabularyContentSchema>;

export const TASK2_QUESTION_TYPES = ["opinion", "discussion", "advantages_disadvantages", "problem_solution", "cause_effect", "two_part"] as const;
export const TASK1_QUESTION_TYPES = ["line_graph", "bar_chart", "pie_chart", "table", "process", "map", "mixed"] as const;
const TASK1_VISUAL_KIND: Record<(typeof TASK1_QUESTION_TYPES)[number], string> = {
  line_graph: "line",
  bar_chart: "bar",
  pie_chart: "pie",
  table: "table",
  process: "process",
  map: "map",
  mixed: "mixed",
};

export const WritingPromptContentSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    taskType: z.enum(["TASK1", "TASK2"]),
    questionType: z.enum([...TASK2_QUESTION_TYPES, ...TASK1_QUESTION_TYPES]),
    prompt: z.string().min(30),
    instructions: z.string().min(20),
    minWords: z.number().int().min(50),
    timeMinutes: z.number().int().min(10).max(60),
    isDiagnostic: z.boolean(),
    /** Full-length Task 2 reserved for mock exams. */
    mockOnly: z.boolean().default(false),
    visual: Task1VisualSchema.optional(),
  })
  .superRefine((w, ctx) => {
    if (w.mockOnly && (w.taskType !== "TASK2" || w.isDiagnostic || w.minWords < 250 || w.timeMinutes !== 40))
      ctx.addIssue({ code: "custom", message: `${w.id}: mock prompts must be full Task 2 (250 words, 40 minutes, not diagnostic)` });
    if (w.taskType === "TASK1") {
      if (!w.visual) ctx.addIssue({ code: "custom", message: `${w.id}: Task 1 prompts need visual data` });
      else if (TASK1_VISUAL_KIND[w.questionType as keyof typeof TASK1_VISUAL_KIND] !== w.visual.kind)
        ctx.addIssue({ code: "custom", message: `${w.id}: questionType ${w.questionType} does not match visual ${w.visual.kind}` });
    } else {
      if (w.visual) ctx.addIssue({ code: "custom", message: `${w.id}: Task 2 prompts must not have a visual` });
      if (!(TASK2_QUESTION_TYPES as readonly string[]).includes(w.questionType))
        ctx.addIssue({ code: "custom", message: `${w.id}: ${w.questionType} is not a Task 2 question type` });
    }
  });
export type WritingPromptContent = z.input<typeof WritingPromptContentSchema>;

export const PhraseContentSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  function: z.string().regex(/^[a-z_]+$/),
  taskType: z.enum(["TASK1", "TASK2", "BOTH"]),
  phrase: z.string().min(3),
  pattern: z.string().min(3),
  example: z.string().min(15),
  uzbek: z.string().min(2),
  note: z.string().min(10),
  commonErrors: z.array(z.string()).min(1),
});
export type PhraseContent = z.infer<typeof PhraseContentSchema>;

export const RubricItemSchema = z.object({
  id: z.string().regex(/^[a-z_]+$/),
  label: z.string().min(3),
  description: z.string().min(10),
  weight: z.number().positive().max(5),
});

export const OpenTaskContentSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    kind: z.enum(["WORD_SENTENCE", "COLLOCATION_SENTENCE", "PHRASE_SENTENCE", "SENTENCE_COMBINING", "PARAGRAPH"]),
    skillCode: z.string(),
    cefr: CefrSchema,
    difficulty: z.number().int().min(1).max(5),
    estimatedSeconds: z.number().int().min(60).max(1800),
    objective: z.string().min(10),
    instructions: z.string().min(10),
    instructionsUz: z.string().min(10),
    prompt: z.string().min(10),
    inputs: z.array(z.string().min(3)),
    requiredAny: z.array(z.array(z.string().min(2)).min(1)),
    minWords: z.number().int().min(3),
    maxWords: z.number().int().max(300),
    maxSentences: z.number().int().min(1).nullable(),
    rubric: z.array(RubricItemSchema).min(2).max(7),
    modelAnswers: z.array(z.string().min(10)).min(1),
    acceptableVariations: z.array(z.string()),
    commonWeaknesses: z.array(z.string()).min(1),
    tags: z.array(z.string()),
    collocationId: z.string().optional(),
    vocabularyItemId: z.string().optional(),
    phraseFunction: z.string().optional(),
  })
  .superRefine((t, ctx) => {
    const add = (m: string) => ctx.addIssue({ code: "custom", message: `${t.id}: ${m}` });
    if (t.minWords > t.maxWords) add("minWords > maxWords");
    if (new Set(t.rubric.map((r) => r.id)).size !== t.rubric.length) add("duplicate rubric ids");
    if (t.kind === "COLLOCATION_SENTENCE" && !t.collocationId) add("collocation task needs collocationId");
    if (t.kind === "WORD_SENTENCE" && !t.vocabularyItemId) add("word task needs vocabularyItemId");
    if (t.kind === "PHRASE_SENTENCE" && !t.phraseFunction) add("phrase task needs phraseFunction");
    if (t.kind === "SENTENCE_COMBINING" && (t.inputs.length < 2 || t.maxSentences !== 1)) add("combining needs ≥2 inputs and maxSentences 1");
    if (t.kind === "PARAGRAPH" && t.maxSentences !== null) add("paragraphs must not limit sentences");
    // Every model answer must satisfy the task's own deterministic checks (no contradictory instructions).
    for (const a of t.modelAnswers) {
      const issues = precheckOpenResponse({ ...t, maxSentences: t.maxSentences }, a);
      if (issues.length) add(`model answer fails its own checks: ${issues.join(" ")} — "${a.slice(0, 40)}…"`);
    }
  });
export type OpenTaskContent = z.infer<typeof OpenTaskContentSchema>;
