import { normalizeAnswer } from "./evaluate";
import type { ReviewQuality } from "./srs";

/**
 * Collocation SRS recall: the student sees the meaning and the example with the key collocate
 * gapped ("Rising sea levels _____ a threat to coastal communities.") and types the missing word.
 */
export type CollocationVerdict = "correct" | "wrong_form" | "known_error" | "incorrect";

const words = (s: string) => normalizeAnswer(s).replace(/[.,;:!?"]/g, "").split(" ").filter(Boolean);

export function judgeCollocationRecall(
  response: string,
  item: { phrase: string; acceptedAnswers: string[]; wrongAlternatives: string[]; example: string },
): CollocationVerdict {
  const r = normalizeAnswer(response).replace(/[.,;:!?"]$/g, "");
  if (!r) return "incorrect";
  const accepted = item.acceptedAnswers.map(normalizeAnswer);
  if (accepted.includes(r)) return "correct";

  // The student typed more than the gap ("pose a threat"): correct if it contains an accepted form
  // and every other word comes from the example sentence.
  const tokens = words(r);
  const exampleWords = new Set(words(item.example));
  if (tokens.length > 1 && accepted.some((a) => tokens.join(" ").includes(a)) && tokens.every((t) => exampleWords.has(t))) {
    return "correct";
  }

  // A typical learner error listed in the content ("make" for "pose", "do" for "make"):
  // the words of a wrong alternative that are not part of the correct phrase.
  const phraseWords = new Set([...words(item.phrase), ...accepted.flatMap(words)]);
  const wrongCollocates = new Set(item.wrongAlternatives.flatMap((w) => words(w).filter((t) => !phraseWords.has(t))));
  if (item.wrongAlternatives.some((w) => normalizeAnswer(w) === r) || (tokens.length === 1 && wrongCollocates.has(r))) return "known_error";

  // Right word, wrong form ("posed" / "posing" for "pose").
  for (const a of accepted) {
    const stem = a.length > 4 ? a.slice(0, -2) : a.slice(0, -1);
    if (stem.length >= 3 && r.startsWith(stem) && Math.abs(r.length - a.length) <= 3 && !r.includes(" ")) return "wrong_form";
  }
  return "incorrect";
}

export function collocationQualities(v: CollocationVerdict): ReviewQuality[] {
  if (v === "correct") return ["AGAIN", "DIFFICULT", "GOOD", "EASY"];
  if (v === "wrong_form") return ["AGAIN", "DIFFICULT"];
  return ["AGAIN"];
}
