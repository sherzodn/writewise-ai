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
