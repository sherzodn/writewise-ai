import { WireRevisionSchema, type WireEvaluation, type WireRevision } from "@/domain/writing-evaluation";
import { WireOpenSchema, type WireOpen } from "@/domain/open-production";
import { LlmError, type JsonRequest, type JsonResult, type LlmProvider } from "./provider";

export type FakeMode = "ok" | "invalid-once" | "invalid" | "refuse" | "down";

/**
 * Deterministic stand-in for tests and E2E (LLM_PROVIDER=fake). Never used in production.
 * Its feedback quotes real sentences from the submission so evidence checks run for real.
 */
export class FakeProvider implements LlmProvider {
  readonly name = "fake";
  readonly model = "fake-examiner";
  calls = 0;

  constructor(private mode: FakeMode = "ok") {}

  async generateJson(req: JsonRequest): Promise<JsonResult> {
    this.calls += 1;
    const usage = { inputTokens: Math.ceil((req.system.length + req.user.length) / 4), outputTokens: 400, cacheReadTokens: 0 };
    if (this.mode === "down") throw new LlmError("UNAVAILABLE", "Fake provider is down.");
    if (this.mode === "refuse") throw new LlmError("REFUSED", "Fake refusal.", usage, this.model);
    if (this.mode === "invalid" || (this.mode === "invalid-once" && this.calls === 1)) {
      return { json: { taskType: "TASK2", criteria: [] }, model: this.model, usage, latencyMs: 1 };
    }
    const json =
      req.schema === WireRevisionSchema ? fakeRevision(req.user) : req.schema === WireOpenSchema ? fakeOpen(req.user) : fakeEvaluation(req.user);
    return { json, model: this.model, usage, latencyMs: 1 };
  }
}

const between = (text: string, tag: string) => text.match(new RegExp(`<${tag}>\\n?([\\s\\S]*?)\\n?</${tag}>`))?.[1]?.trim() ?? "";

function fakeRevision(user: string): WireRevision {
  const original = between(user, "original_passage");
  const revised = between(user, "student_revision");
  const changed = revised.replace(/\s+/g, " ").toLowerCase() !== original.replace(/\s+/g, " ").toLowerCase();
  return changed
    ? { verdict: "FIXED", comment: "The revision corrects the original problem." }
    : { verdict: "NOT_FIXED", comment: "The passage is unchanged, so the original problem remains." };
}

/**
 * Rates every rubric criterion MET, unless the answer contains the marker error "informations",
 * which is reported as a verbatim-quoted grammar error and lowers the accuracy criterion.
 */
function fakeOpen(user: string): WireOpen {
  const answer = between(user, "student_answer");
  const ids = [...between(user, "rubric").matchAll(/^- ([a-z_]+):/gm)].map((m) => m[1]);
  const flawed = /\binformations\b/i.test(answer);
  return {
    rubric: ids.map((id) => ({
      id,
      rating: flawed && id === "accuracy" ? "NOT_MET" : "MET",
      comment: flawed && id === "accuracy" ? "There is a countability error." : "This criterion is satisfied.",
    })),
    errors: flawed
      ? [
          {
            original: answer.match(/\binformations\b/i)![0],
            category: "GRAMMAR",
            explanation: "'Information' is uncountable, so it has no plural form.",
            explanationUz: "'Information' sanalmaydigan ot, ko'plik shakli yo'q.",
            corrected: "information",
            patternKey: null,
          },
        ]
      : [],
    feedback: flawed ? "Your idea is clear. Check countable and uncountable nouns." : "Accurate and clear. Well done.",
    feedbackUz: flawed ? "Fikringiz aniq. Sanaladigan va sanalmaydigan otlarni tekshiring." : "Aniq va to'g'ri. Barakalla.",
    improvedVersion: flawed ? answer.replace(/\binformations\b/gi, "information") : null,
  };
}

function fakeEvaluation(user: string): WireEvaluation {
  const taskType = /Task type: TASK1/.test(user) ? "TASK1" : "TASK2";
  const response = between(user, "student_response");
  const sentences = response.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 10);
  const first = sentences[0] ?? response;
  const second = sentences[1] ?? null;
  const taskCriterion = taskType === "TASK1" ? "TASK_ACHIEVEMENT" : "TASK_RESPONSE";
  return {
    taskType,
    promptRequirements: ["State a clear position", "Support it with developed reasons"],
    completenessNote: "The response addresses the task but development is limited.",
    criteria: [
      { criterion: taskCriterion, band: 6, evidence: [first], feedback: "A position is given but ideas need fuller support.", improvements: ["Extend each main idea with an example."] },
      { criterion: "COHERENCE_COHESION", band: 6, evidence: [], feedback: "Ideas are arranged logically; linking is sometimes mechanical.", improvements: ["Vary cohesive devices."] },
      { criterion: "LEXICAL_RESOURCE", band: 6.5, evidence: [], feedback: "Adequate range with some imprecise choices.", improvements: ["Use more precise topic vocabulary."] },
      { criterion: "GRAMMATICAL_RANGE_ACCURACY", band: 6, evidence: [], feedback: "A mix of structures with noticeable errors.", improvements: ["Check subject–verb agreement."] },
    ],
    estimatedOverallBand: 6,
    strengths: [{ point: "Clear opening statement", example: first }],
    sentenceFeedback: [
      {
        original: first,
        category: "GRAMMAR",
        explanation: "The verb must agree with the head noun of the subject.",
        explanationUz: "Kesim egadagi asosiy otga mos kelishi kerak.",
        corrected: `${first.replace(/[.!?]$/, "")} (corrected).`,
        alternative: null,
        practicePrompt: "Rewrite the sentence so that the verb agrees with its subject.",
        patternKey: "grammar.subject_verb_agreement.head_noun",
      },
      ...(second
        ? [
            {
              original: second,
              category: "STYLISTIC_IMPROVEMENT" as const,
              explanation: "Correct, but a more concise phrasing is available.",
              explanationUz: "To'g'ri, lekin qisqaroq ifoda mumkin.",
              corrected: null,
              alternative: "A shorter, more direct version of this sentence.",
              practicePrompt: "Try to say the same idea in fewer words.",
              patternKey: null,
            },
          ]
        : []),
    ],
    recurringErrors: [{ pattern: "Subject–verb agreement", description: "Verbs do not always agree with the head noun.", occurrences: 1 }],
    priorityActions: ["Check every verb against its subject before submitting."],
    revisionExercises: [{ instruction: "Rewrite the first sentence correctly.", targetSentence: first }],
    confidenceAndLimitations: { confidence: "MEDIUM", notes: ["Fake provider used for testing."] },
  };
}
