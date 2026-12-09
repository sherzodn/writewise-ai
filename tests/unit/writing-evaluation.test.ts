import { describe, expect, it } from "vitest";
import {
  bandToScore,
  checkEvaluation,
  genericPattern,
  isValidBand,
  overallBand,
  quoteAppearsIn,
  WireRevisionSchema,
  type WireEvaluation,
} from "@/domain/writing-evaluation";
import { FakeProvider } from "@/server/ai/fake";
import { PROMPTS, promptHash } from "@/server/ai/prompts";

const RESPONSE =
  "Many people believes that public transport should be free. In my opinion, this policy has clear benefits for big cities. " +
  "Firstly, it would reduce traffic congestion because more commuters would leave their cars at home.";

function valid(): WireEvaluation {
  return {
    taskType: "TASK2",
    promptRequirements: ["Give an opinion"],
    completenessNote: "Partial essay.",
    criteria: [
      { criterion: "TASK_RESPONSE", band: 6, evidence: ["In my opinion, this policy has clear benefits"], feedback: "Clear position.", improvements: ["Develop ideas."] },
      { criterion: "COHERENCE_COHESION", band: 6.5, evidence: [], feedback: "Logical.", improvements: [] },
      { criterion: "LEXICAL_RESOURCE", band: 6, evidence: [], feedback: "Adequate.", improvements: [] },
      { criterion: "GRAMMATICAL_RANGE_ACCURACY", band: 5.5, evidence: [], feedback: "Some errors.", improvements: [] },
    ],
    estimatedOverallBand: 6,
    strengths: [{ point: "Clear opinion", example: "In my opinion" }],
    sentenceFeedback: [
      {
        original: "Many people believes that public transport should be free.",
        category: "GRAMMAR",
        explanation: "'People' is plural, so the verb is 'believe'.",
        explanationUz: "'People' ko'plikda, shuning uchun 'believe'.",
        corrected: "Many people believe that public transport should be free.",
        alternative: null,
        practicePrompt: "Write a sentence starting with 'Many students…'.",
        patternKey: "grammar.subject_verb_agreement.head_noun",
      },
    ],
    recurringErrors: [],
    priorityActions: ["Check subject–verb agreement."],
    revisionExercises: [],
    confidenceAndLimitations: { confidence: "MEDIUM", notes: [] },
  };
}

const ctx = { taskType: "TASK2" as const, response: RESPONSE };

describe("band arithmetic", () => {
  it("accepts only 0–9 in half-band steps", () => {
    expect(isValidBand(6.5)).toBe(true);
    expect(isValidBand(0)).toBe(true);
    expect(isValidBand(9)).toBe(true);
    expect(isValidBand(6.3)).toBe(false);
    expect(isValidBand(9.5)).toBe(false);
    expect(isValidBand(-1)).toBe(false);
    expect(isValidBand(Number.NaN)).toBe(false);
  });

  it("rounds the mean like IELTS: .25 → .5, .75 → next whole band", () => {
    expect(overallBand([6, 6, 6, 6])).toBe(6);
    expect(overallBand([6, 6, 6, 7])).toBe(6.5); // 6.25
    expect(overallBand([6.5, 6.5, 6.5, 7.5])).toBe(7); // 6.75
    expect(overallBand([6, 6, 6.5, 6])).toBe(6); // 6.125
    expect(overallBand([6.5, 6.5, 6, 6])).toBe(6.5); // 6.25
    expect(overallBand([7, 7, 7, 6.5])).toBe(7); // 6.875
  });

  it("maps a band to a learner-model score", () => {
    expect(bandToScore(9)).toBe(1);
    expect(bandToScore(4.5)).toBe(0.5);
  });
});

describe("quoteAppearsIn", () => {
  it("ignores case, whitespace and curly quotes, but rejects invented text", () => {
    expect(quoteAppearsIn("many  people BELIEVES", RESPONSE)).toBe(true);
    expect(quoteAppearsIn("It’s", "It's fine")).toBe(true);
    expect(quoteAppearsIn("Governments must ban cars", RESPONSE)).toBe(false);
    expect(quoteAppearsIn("a", RESPONSE)).toBe(false);
  });
});

describe("checkEvaluation", () => {
  it("accepts a valid reply and recomputes the overall band server-side", () => {
    const r = checkEvaluation({ ...valid(), estimatedOverallBand: 8 }, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.overallBand).toBe(6); // mean 6.0, not the model's 8
    expect(r.value.modelOverallBand).toBe(8);
    expect(r.value.criteria.map((c) => c.criterion)).toEqual(["TASK_RESPONSE", "COHERENCE_COHESION", "LEXICAL_RESOURCE", "GRAMMATICAL_RANGE_ACCURACY"]);
    expect(r.value.sentenceFeedback[0].isError).toBe(true);
    expect(r.value.droppedItems).toBe(0);
  });

  it("rejects malformed JSON shapes, invalid bands, wrong or missing criteria, task mismatch", () => {
    expect(checkEvaluation(null, ctx).ok).toBe(false);
    expect(checkEvaluation({ taskType: "TASK2" }, ctx).ok).toBe(false);
    const badBand = valid();
    badBand.criteria[0].band = 6.3;
    expect(checkEvaluation(badBand, ctx).ok).toBe(false);
    const task1Criterion = valid();
    task1Criterion.criteria[0].criterion = "TASK_ACHIEVEMENT";
    expect(checkEvaluation(task1Criterion, ctx).ok).toBe(false);
    const missing = valid();
    missing.criteria.pop();
    expect(checkEvaluation(missing, ctx).ok).toBe(false);
    const dup = valid();
    dup.criteria[3] = { ...dup.criteria[2] };
    expect(checkEvaluation(dup, ctx).ok).toBe(false);
    expect(checkEvaluation(valid(), { ...ctx, taskType: "TASK1" }).ok).toBe(false);
  });

  it("drops quotes that are not in the student's text instead of trusting them", () => {
    const e = valid();
    e.criteria[0].evidence.push("Governments should ban all private cars.");
    e.sentenceFeedback.push({ ...e.sentenceFeedback[0], original: "Cars is bad for the environment." });
    const r = checkEvaluation(e, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.criteria[0].evidence).toEqual(["In my opinion, this policy has clear benefits"]);
    expect(r.value.sentenceFeedback).toHaveLength(1);
    expect(r.value.droppedItems).toBe(1);
  });

  it("fails the whole reply when most sentence quotes are unverifiable", () => {
    const e = valid();
    const fake = { ...e.sentenceFeedback[0], original: "This sentence was never written." };
    e.sentenceFeedback.push(fake, fake, fake);
    expect(checkEvaluation(e, ctx).ok).toBe(false);
  });

  it("requires a correction for errors but not for optional style suggestions", () => {
    const e = valid();
    e.sentenceFeedback[0].corrected = null;
    const r1 = checkEvaluation(e, ctx);
    expect(r1.ok && r1.value.sentenceFeedback.length).toBe(0);

    const s = valid();
    s.sentenceFeedback[0] = { ...s.sentenceFeedback[0], category: "STYLISTIC_IMPROVEMENT", corrected: null, alternative: "People widely believe…", patternKey: null };
    const r2 = checkEvaluation(s, ctx);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.value.sentenceFeedback[0].isError).toBe(false);
  });
});

describe("genericPattern", () => {
  it("maps categories to Mistake Bank patterns, task-aware for relevance", () => {
    expect(genericPattern("COLLOCATION", "TASK2")).toMatchObject({ patternKey: "writing.collocation.unnatural", category: "COLLOCATION", skillCode: "collocation.academic" });
    expect(genericPattern("TASK_RELEVANCE", "TASK1").category).toBe("TASK_ACHIEVEMENT");
    expect(genericPattern("TASK_RELEVANCE", "TASK2").category).toBe("TASK_RESPONSE");
    for (const k of ["GRAMMAR", "SPELLING_PUNCTUATION", "WORD_CHOICE", "AWKWARD_EXPRESSION", "COHERENCE_LOGIC"] as const) {
      expect(genericPattern(k, "TASK2").patternKey).toMatch(/^[a-z_]+\.[a-z_]+\.[a-z_]+$/);
    }
  });
});

describe("prompts and fake provider", () => {
  it("prompt ids are versioned and hashes are stable", () => {
    expect(PROMPTS.examiner.id).toMatch(/-v\d+$/);
    expect(PROMPTS.revision.id).toMatch(/-v\d+$/);
    expect(promptHash(PROMPTS.examiner.text)).toBe(promptHash(PROMPTS.examiner.text));
    expect(promptHash(PROMPTS.examiner.text)).not.toBe(promptHash(PROMPTS.revision.text));
  });

  it("fake provider output passes the same validation as real output", async () => {
    const fake = new FakeProvider();
    const user = `Task type: TASK2\n<student_response>\n${RESPONSE}\n</student_response>`;
    const res = await fake.generateJson({ system: "s", user, schema: WireRevisionSchema.or(WireRevisionSchema), maxTokens: 10 });
    const r = checkEvaluation(res.json, ctx);
    expect(r.ok).toBe(true);
  });
});
