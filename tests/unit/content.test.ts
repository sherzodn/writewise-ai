import { describe, expect, it } from "vitest";
import { loadContent } from "@/content";
import { evaluateResponse } from "@/domain/evaluate";
import { judgeRecall } from "@/server/services/vocabulary";

const content = loadContent();

describe("content bank", () => {
  it("passes schema and cross-reference validation", () => {
    expect(content.exercises.length).toBeGreaterThan(60);
    expect(content.vocabulary).toHaveLength(30);
  });

  it("has diagnostic items for every practice-enabled skill and practice items outside the diagnostic", () => {
    for (const skill of content.skills.filter((s) => s.practiceEnabled)) {
      const items = content.exercises.filter((e) => e.skillCode === skill.code);
      expect(items.some((e) => e.isDiagnostic), `${skill.code} diagnostic`).toBe(true);
      if (skill.category !== "VOCABULARY") {
        expect(items.filter((e) => !e.isDiagnostic).length, `${skill.code} practice`).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it("every exercise's own answer key is accepted by the evaluator", () => {
    for (const e of content.exercises) {
      const response = "correctIndex" in e.answer ? { choiceIndex: e.answer.correctIndex } : { text: e.answer.accepted[0] };
      expect(evaluateResponse(e.type, e.answer, e.options ?? null, response).isCorrect, e.id).toBe(true);
    }
  });

  it("error-correction prompts are not themselves accepted answers", () => {
    for (const e of content.exercises.filter((x) => x.type === "ERROR_CORRECTION")) {
      expect(evaluateResponse(e.type, e.answer, null, { text: e.prompt }).isCorrect, e.id).toBe(false);
    }
  });

  it("IELTS criteria are not practice-enabled in Phase 1 (assessed only from evaluated writing)", () => {
    const criteria = content.skills.filter((s) => s.category === "IELTS_CRITERION").map((s) => s.code).sort();
    expect(criteria).toEqual([
      "ielts.coherence_cohesion",
      "ielts.grammatical_range_accuracy",
      "ielts.lexical_resource",
      "ielts.task_achievement",
      "ielts.task_response",
    ]);
    expect(content.skills.filter((s) => s.category === "IELTS_CRITERION").every((s) => !s.practiceEnabled)).toBe(true);
  });

  it("every vocabulary item's accepted form is judged correct", () => {
    for (const v of content.vocabulary) expect(judgeRecall(v.acceptedForms[0], v), v.id).toBe("correct");
  });
});
