export const MASTERY_LABEL: Record<string, { label: string; tone: "slate" | "rose" | "amber" | "blue" | "green" }> = {
  NOT_ASSESSED: { label: "Not assessed", tone: "slate" },
  BEGINNER: { label: "Beginner", tone: "rose" },
  DEVELOPING: { label: "Developing", tone: "amber" },
  COMPETENT: { label: "Competent", tone: "blue" },
  STRONG: { label: "Strong", tone: "green" },
  MASTERED: { label: "Mastered", tone: "green" },
};

export const ACTIVITY_LABEL: Record<string, string> = {
  DIAGNOSTIC: "Diagnostic assessment",
  VOCAB_SRS: "Vocabulary review",
  COLLOCATIONS: "Collocations",
  GRAMMAR: "Grammar",
  SENTENCE: "Sentence construction",
  WRITING: "Writing practice",
  MISTAKE_REVIEW: "Mistake review",
  COLLOCATION_SRS: "Collocation review",
  SENTENCE_GYM: "Sentence Gym",
  PARAGRAPH: "Paragraph Lab",
  CHECKPOINT: "Checkpoint retest",
  MOCK_EXAM: "Mock exam (60 min)",
};

export const OPEN_VERDICT_LABEL: Record<string, { label: string; tone: "rose" | "amber" | "green" }> = {
  MEETS: { label: "Meets the goal", tone: "green" },
  PARTLY: { label: "Partly there", tone: "amber" },
  NOT_YET: { label: "Not yet", tone: "rose" },
};

export const RATING_LABEL: Record<string, { label: string; tone: "rose" | "amber" | "green" }> = {
  MET: { label: "Met", tone: "green" },
  PARTLY: { label: "Partly", tone: "amber" },
  NOT_MET: { label: "Not met", tone: "rose" },
};

export const OPEN_KIND_LABEL: Record<string, string> = {
  WORD_SENTENCE: "Word in use",
  COLLOCATION_SENTENCE: "Collocation in use",
  PHRASE_SENTENCE: "Academic phrase",
  SENTENCE_COMBINING: "Sentence combining",
  PARAGRAPH: "Paragraph",
};

export const MISTAKE_STATUS: Record<string, { label: string; tone: "rose" | "amber" | "green" }> = {
  ACTIVE: { label: "Active", tone: "rose" },
  IMPROVING: { label: "Improving", tone: "amber" },
  RESOLVED: { label: "Resolved", tone: "green" },
};

export const LANGUAGE_MODE_LABEL = {
  BILINGUAL: { label: "Bilingual", hint: "English content with Uzbek explanations shown alongside." },
  ENGLISH_DOMINANT: { label: "English-dominant", hint: "English by default; Uzbek available when you tap 'O'zbekcha'." },
  IMMERSION: { label: "English immersion", hint: "English only." },
} as const;

export const FEEDBACK_CATEGORY_LABEL: Record<string, { label: string; tone: "slate" | "rose" | "amber" | "blue" | "green" }> = {
  GRAMMAR: { label: "Grammar error", tone: "rose" },
  SPELLING_PUNCTUATION: { label: "Spelling / punctuation", tone: "rose" },
  WORD_CHOICE: { label: "Word choice", tone: "rose" },
  COLLOCATION: { label: "Collocation", tone: "rose" },
  AWKWARD_EXPRESSION: { label: "Awkward but understandable", tone: "amber" },
  COHERENCE_LOGIC: { label: "Coherence / logic", tone: "amber" },
  TASK_RELEVANCE: { label: "Task relevance", tone: "amber" },
  STYLISTIC_IMPROVEMENT: { label: "Optional style improvement", tone: "blue" },
};

export const REVISION_VERDICT_LABEL: Record<string, { label: string; tone: "rose" | "amber" | "green" }> = {
  FIXED: { label: "Fixed", tone: "green" },
  PARTIALLY_FIXED: { label: "Partly fixed", tone: "amber" },
  NOT_FIXED: { label: "Not fixed yet", tone: "rose" },
};

export const formatBand = (b: number | string | { toString(): string }) => Number(b.toString()).toFixed(1);

export const WRITING_CONTEXT_LABEL: Record<string, string> = { DIAGNOSTIC: "Diagnostic", PRACTICE: "Practice", MOCK: "Mock exam" };
