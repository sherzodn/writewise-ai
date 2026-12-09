import { describe, expect, it } from "vitest";
import { evaluateResponse, normalizeAnswer } from "@/domain/evaluate";
import { rankMistakes, recordCorrectOnPattern, recordOccurrence, recurrenceWeight } from "@/domain/mistakes";
import { selectExercises, targetDifficulty } from "@/domain/selection";
import { allowedQualities, judgeRecall } from "@/server/services/vocabulary";

describe("evaluateResponse", () => {
  const opts = ["a", "the", "an"];
  it("scores multiple choice by index", () => {
    expect(evaluateResponse("MULTIPLE_CHOICE", { correctIndex: 1 }, opts, { choiceIndex: 1 })).toEqual({ isCorrect: true, score: 1, correctAnswer: "the" });
    expect(evaluateResponse("MULTIPLE_CHOICE", { correctIndex: 1 }, opts, { choiceIndex: 0 }).isCorrect).toBe(false);
  });

  it("accepts any listed variant, ignoring case, spacing, curly quotes and final punctuation", () => {
    const key = { accepted: ["has decreased", "has been decreasing"] };
    for (const text of ["has decreased", "Has  Decreased.", " has been decreasing "]) {
      expect(evaluateResponse("GAP_FILL", key, null, { text }).isCorrect).toBe(true);
    }
    expect(evaluateResponse("GAP_FILL", key, null, { text: "decreased" }).isCorrect).toBe(false);
    expect(evaluateResponse("GAP_FILL", key, null, { text: "   " }).isCorrect).toBe(false);
    expect(normalizeAnswer("People’s health ,ok")).toBe("people's health,ok");
  });

  it("does not accept a wrong response shape", () => {
    expect(evaluateResponse("GAP_FILL", { accepted: ["in"] }, null, { choiceIndex: 0 }).isCorrect).toBe(false);
    expect(evaluateResponse("MULTIPLE_CHOICE", { correctIndex: 0 }, opts, { text: "a" }).isCorrect).toBe(false);
  });
});

describe("mistake aggregation", () => {
  it("counts occurrences and resets the streak", () => {
    let m = recordOccurrence(null);
    m = recordOccurrence(m);
    expect(m).toEqual({ occurrenceCount: 2, correctStreak: 0, status: "ACTIVE" });
  });

  it("moves ACTIVE → IMPROVING (3) → RESOLVED (6), and a new occurrence reactivates", () => {
    let m = recordOccurrence(null);
    for (let i = 0; i < 3; i++) m = recordCorrectOnPattern(m);
    expect(m.status).toBe("IMPROVING");
    for (let i = 0; i < 3; i++) m = recordCorrectOnPattern(m);
    expect(m.status).toBe("RESOLVED");
    m = recordOccurrence(m);
    expect(m).toMatchObject({ status: "ACTIVE", occurrenceCount: 2, correctStreak: 0 });
  });

  it("weights recurring patterns more, with a cap", () => {
    expect(recurrenceWeight(1)).toBe(1);
    expect(recurrenceWeight(3)).toBe(1.5);
    expect(recurrenceWeight(50)).toBe(2);
  });

  it("ranks active and frequent mistakes first", () => {
    const d = new Date();
    const ranked = rankMistakes([
      { id: "r", status: "RESOLVED" as const, occurrenceCount: 9, lastSeenAt: d },
      { id: "a1", status: "ACTIVE" as const, occurrenceCount: 1, lastSeenAt: d },
      { id: "a5", status: "ACTIVE" as const, occurrenceCount: 5, lastSeenAt: d },
      { id: "i", status: "IMPROVING" as const, occurrenceCount: 7, lastSeenAt: d },
    ]);
    expect(ranked.map((m) => m.id)).toEqual(["a5", "a1", "i", "r"]);
  });
});

describe("selectExercises", () => {
  const pool = [
    { id: "e1", difficulty: 1, groupKey: "g1", patternKey: "p.a.x" },
    { id: "e2", difficulty: 2, groupKey: "g1", patternKey: "p.a.x" },
    { id: "e3", difficulty: 3, groupKey: "g2", patternKey: "p.a.y" },
    { id: "e4", difficulty: 4, groupKey: "g3", patternKey: "p.a.z" },
    { id: "e5", difficulty: 5, groupKey: "g4", patternKey: "p.a.z" },
  ];
  const now = new Date("2026-12-09T08:00:00Z");
  const ctx = { count: 3, proficiency: null, lastAttemptAt: new Map<string, Date>(), activePatterns: new Set<string>(), now, seed: "s" };

  it("is deterministic for the same seed", () => {
    expect(selectExercises(pool, ctx)).toEqual(selectExercises(pool, ctx));
  });

  it("avoids two items from the same group when other groups are available", () => {
    const groups = selectExercises(pool, { ...ctx, count: 4 }).map((e) => e.groupKey);
    expect(new Set(groups).size).toBe(4);
  });

  it("prefers items targeting active mistakes and pushes recently seen items down", () => {
    const chosen = selectExercises(pool, {
      ...ctx,
      count: 1,
      proficiency: 1, // target difficulty 5
      activePatterns: new Set(["p.a.z"]),
      lastAttemptAt: new Map([["e4", new Date(now.getTime() - 3600_000)]]),
    });
    expect(chosen[0].id).toBe("e5");
  });

  it("targets difficulty from proficiency", () => {
    expect(targetDifficulty(null)).toBe(3);
    expect(targetDifficulty(1)).toBe(5);
  });
});

describe("vocabulary recall judging", () => {
  const item = { headword: "fluctuate", acceptedForms: ["fluctuated"], wordFamily: ["fluctuation (n)"] };
  it("distinguishes correct, wrong form and incorrect", () => {
    expect(judgeRecall("Fluctuated", item)).toBe("correct");
    expect(judgeRecall("fluctuate", item)).toBe("wrong_form");
    expect(judgeRecall("fluctuation", item)).toBe("wrong_form");
    expect(judgeRecall("increased", item)).toBe("incorrect");
    expect(judgeRecall("", item)).toBe("incorrect");
  });
  it("restricts self-ratings by verdict", () => {
    expect(allowedQualities("incorrect")).toEqual(["AGAIN"]);
    expect(allowedQualities("wrong_form")).toEqual(["AGAIN", "DIFFICULT"]);
    expect(allowedQualities("correct")).toContain("EASY");
  });
});
