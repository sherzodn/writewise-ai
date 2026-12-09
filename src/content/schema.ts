import { z } from "zod";
import { AnswerKeySchema } from "@/domain/evaluate";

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

export const CollocationContentSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  phrase: z.string().min(3),
  pattern: z.string().min(3),
  meaning: z.string().min(5),
  uzbek: z.string().min(2),
  example: z.string().min(10),
  wrongAlternatives: z.array(z.string()).min(1),
  topicTags: z.array(z.string()),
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

export const WritingPromptContentSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  taskType: z.enum(["TASK1", "TASK2"]),
  questionType: z.enum(["opinion", "discussion", "advantages_disadvantages", "problem_solution", "cause_effect", "two_part"]),
  prompt: z.string().min(30),
  instructions: z.string().min(20),
  minWords: z.number().int().min(50),
  timeMinutes: z.number().int().min(10).max(60),
  isDiagnostic: z.boolean(),
});
export type WritingPromptContent = z.infer<typeof WritingPromptContentSchema>;
