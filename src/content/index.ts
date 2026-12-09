import { z } from "zod";
import {
  CollocationContentSchema,
  ExerciseContentSchema,
  OpenTaskContentSchema,
  PhraseContentSchema,
  SkillContentSchema,
  VocabularyContentSchema,
  WritingPromptContentSchema,
} from "./schema";
import { SKILLS } from "./skills";
import { EXERCISES } from "./exercises";
import { COLLOCATIONS } from "./collocations";
import { VOCABULARY } from "./vocabulary";
import { WRITING_PROMPTS } from "./writing-prompts";
import { PHRASE_FUNCTIONS, PHRASES } from "./phrases";
import { OPEN_TASKS } from "./open-tasks";

export { PHRASE_FUNCTIONS } from "./phrases";

export const CONTENT_VERSION = 3;

export interface ContentBundle {
  skills: typeof SKILLS;
  exercises: typeof EXERCISES;
  collocations: typeof COLLOCATIONS;
  vocabulary: typeof VOCABULARY;
  writingPrompts: z.output<typeof WritingPromptContentSchema>[];
  phrases: typeof PHRASES;
  openTasks: typeof OPEN_TASKS;
}

/** Parse every item and check cross-references; throws with all problems listed. */
export function loadContent(): ContentBundle {
  const problems: string[] = [];
  const parse = <T>(schema: z.ZodType<T>, items: unknown[], label: string): T[] =>
    items.map((item, i) => {
      const r = schema.safeParse(item);
      if (!r.success) problems.push(`${label}[${i}]: ${r.error.issues.map((x) => x.message).join("; ")}`);
      return item as T;
    });

  const skills = parse(SkillContentSchema, SKILLS, "skill");
  const exercises = parse(ExerciseContentSchema, EXERCISES, "exercise");
  const collocations = parse(CollocationContentSchema, COLLOCATIONS, "collocation");
  const vocabulary = parse(VocabularyContentSchema, VOCABULARY, "vocabulary");
  const writingPrompts = parse(WritingPromptContentSchema, WRITING_PROMPTS, "writingPrompt").map((w) => ({
    ...w,
    mockOnly: w.mockOnly ?? false,
  }));
  const phrases = parse(PhraseContentSchema, PHRASES, "phrase");
  const openTasks = parse(OpenTaskContentSchema, OPEN_TASKS, "openTask");

  const dupes = (ids: string[], label: string) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) problems.push(`duplicate ${label}: ${id}`);
      seen.add(id);
    }
  };
  dupes(skills.map((s) => s.code), "skill code");
  dupes(exercises.map((e) => e.id), "exercise id");
  dupes(exercises.map((e) => `${e.prompt} | ${(e.options ?? []).join(" / ")}`), "exercise content");
  dupes(collocations.map((c) => c.id), "collocation id");
  dupes(vocabulary.map((v) => v.id), "vocabulary id");
  dupes(vocabulary.map((v) => v.headword.toLowerCase()), "vocabulary headword");
  dupes(writingPrompts.map((w) => w.id), "writing prompt id");
  dupes(writingPrompts.map((w) => w.prompt), "writing prompt text");
  dupes(collocations.map((c) => c.phrase.toLowerCase()), "collocation phrase");
  dupes(phrases.map((p) => p.id), "phrase id");
  dupes(phrases.map((p) => p.phrase.toLowerCase()), "phrase text");
  dupes(openTasks.map((t) => t.id), "open task id");
  dupes(openTasks.map((t) => `${t.prompt} | ${t.inputs.join(" / ")}`), "open task content");

  const skillCodes = new Set(skills.map((s) => s.code));
  const collIds = new Set(collocations.map((c) => c.id));
  const titleByPattern = new Map<string, string>();
  for (const e of exercises) {
    if (!skillCodes.has(e.skillCode)) problems.push(`${e.id}: unknown skill ${e.skillCode}`);
    if (e.collocationId && !collIds.has(e.collocationId)) problems.push(`${e.id}: unknown collocation ${e.collocationId}`);
    const t = titleByPattern.get(e.patternKey);
    if (t && t !== e.mistakeTitle) problems.push(`${e.id}: patternKey ${e.patternKey} has inconsistent titles`);
    titleByPattern.set(e.patternKey, e.mistakeTitle);
  }
  if (!writingPrompts.some((w) => w.isDiagnostic)) problems.push("no diagnostic writing prompt");

  const functionIds = new Set<string>(PHRASE_FUNCTIONS.map((f) => f.id));
  for (const p of phrases) if (!functionIds.has(p.function)) problems.push(`${p.id}: unknown phrase function ${p.function}`);
  for (const f of PHRASE_FUNCTIONS) if (!phrases.some((p) => p.function === f.id)) problems.push(`phrase function ${f.id} has no phrases`);
  const vocabIds = new Set(vocabulary.map((v) => v.id));
  for (const t of openTasks) {
    if (!skillCodes.has(t.skillCode)) problems.push(`${t.id}: unknown skill ${t.skillCode}`);
    if (t.collocationId && !collIds.has(t.collocationId)) problems.push(`${t.id}: unknown collocation ${t.collocationId}`);
    if (t.vocabularyItemId && !vocabIds.has(t.vocabularyItemId)) problems.push(`${t.id}: unknown vocabulary item ${t.vocabularyItemId}`);
    if (t.phraseFunction && !functionIds.has(t.phraseFunction)) problems.push(`${t.id}: unknown phrase function ${t.phraseFunction}`);
  }

  if (problems.length) throw new Error(`Content validation failed:\n- ${problems.join("\n- ")}`);
  return { skills, exercises, collocations, vocabulary, writingPrompts, phrases, openTasks };
}
