import { z } from "zod";

export type ExerciseType = "MULTIPLE_CHOICE" | "GAP_FILL" | "ERROR_CORRECTION";

export const AnswerKeySchema = z.union([
  z.object({ correctIndex: z.number().int().min(0) }),
  z.object({ accepted: z.array(z.string().min(1)).min(1) }),
]);
export type AnswerKey = z.infer<typeof AnswerKeySchema>;

export const ResponseSchema = z.union([
  z.object({ choiceIndex: z.number().int().min(0).max(10) }),
  z.object({ text: z.string().max(500) }),
]);
export type ExerciseResponse = z.infer<typeof ResponseSchema>;

export interface EvaluationResult {
  isCorrect: boolean;
  score: number;
  /** The canonical correct answer to show the student. */
  correctAnswer: string;
}

/**
 * Normalise free text for comparison: case, whitespace, typographic quotes/dashes,
 * and trailing sentence punctuation are not meaningful for these closed items.
 */
export function normalizeAnswer(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim()
    .replace(/[.!?]+$/, "")
    .trim();
}

export function evaluateResponse(
  type: ExerciseType,
  key: AnswerKey,
  options: string[] | null,
  response: ExerciseResponse,
): EvaluationResult {
  if (type === "MULTIPLE_CHOICE") {
    if (!("correctIndex" in key) || !options) throw new Error("Multiple-choice exercise is missing its key or options");
    const correctAnswer = options[key.correctIndex];
    if (!("choiceIndex" in response)) return { isCorrect: false, score: 0, correctAnswer };
    const isCorrect = response.choiceIndex === key.correctIndex;
    return { isCorrect, score: isCorrect ? 1 : 0, correctAnswer };
  }

  if (!("accepted" in key)) throw new Error("Text exercise is missing accepted answers");
  const correctAnswer = key.accepted[0];
  if (!("text" in response)) return { isCorrect: false, score: 0, correctAnswer };
  const given = normalizeAnswer(response.text);
  if (!given) return { isCorrect: false, score: 0, correctAnswer };
  const isCorrect = key.accepted.some((a) => normalizeAnswer(a) === given);
  return { isCorrect, score: isCorrect ? 1 : 0, correctAnswer };
}

export function responseToText(response: ExerciseResponse, options: string[] | null): string {
  if ("choiceIndex" in response) return options?.[response.choiceIndex] ?? `(option ${response.choiceIndex + 1})`;
  return response.text;
}
