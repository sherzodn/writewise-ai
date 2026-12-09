import { describe, expect, it } from "vitest";
import { buildDailyPlan, exercisesForMinutes, fitToBudget, planTotal, type PlanInput } from "@/domain/daily-plan";
import type { SkillPriority } from "@/domain/priority";

const pr = (skillCode: string, score: number): SkillPriority => ({
  skillCode,
  score,
  factors: { errorFrequency: 0, recentWeakness: 0, ieltsImportance: 0, reviewDue: 0, prerequisite: 0 },
  reason: `${skillCode} reason`,
  reasonUz: `${skillCode} sabab`,
});

const base: PlanInput = {
  budgetMinutes: 90,
  diagnosticCompleted: true,
  vocabDue: 20,
  vocabNewAvailable: 10,
  grammar: [pr("grammar.articles", 0.8), pr("grammar.passive_voice", 0.4)],
  collocation: pr("collocation.academic", 0.5),
  sentence: pr("sentence.construction", 0.6),
  activeMistakes: [{ patternKey: "grammar.articles.the_superlative", title: "Missing the", occurrenceCount: 3 }],
  writingAvailable: true,
};

describe("buildDailyPlan", () => {
  it("uses the default 90-minute distribution", () => {
    const plan = buildDailyPlan(base);
    expect(plan.map((p) => [p.activity, p.minutes])).toEqual([
      ["VOCAB_SRS", 15],
      ["COLLOCATIONS", 10],
      ["GRAMMAR", 15],
      ["SENTENCE", 15],
      ["WRITING", 25],
      ["MISTAKE_REVIEW", 10],
    ]);
    expect(planTotal(plan)).toBe(90);
    expect(plan.every((p) => p.reason && p.reasonUz)).toBe(true);
  });

  it("starts with the diagnostic before any evidence exists", () => {
    const plan = buildDailyPlan({ ...base, diagnosticCompleted: false });
    expect(plan[0].activity).toBe("DIAGNOSTIC");
    expect(planTotal(plan)).toBeLessThanOrEqual(90);
  });

  it("reallocates freed time to grammar and splits it when two topics are close", () => {
    const plan = buildDailyPlan({
      ...base,
      activeMistakes: [],
      vocabDue: 2,
      vocabNewAvailable: 0,
      grammar: [pr("grammar.articles", 0.8), pr("grammar.verb_tenses", 0.7)],
    });
    const grammar = plan.filter((p) => p.activity === "GRAMMAR");
    expect(grammar.map((g) => g.skillCode)).toEqual(["grammar.articles", "grammar.verb_tenses"]);
    expect(grammar.reduce((a, g) => a + g.minutes, 0)).toBe(15 + 10 + 5);
    expect(plan.find((p) => p.activity === "VOCAB_SRS")!.minutes).toBe(10);
    expect(plan.some((p) => p.activity === "MISTAKE_REVIEW")).toBe(false);
    expect(planTotal(plan)).toBe(90);
  });

  it("does not split grammar when the second topic is much lower", () => {
    const plan = buildDailyPlan({ ...base, activeMistakes: [] });
    expect(plan.filter((p) => p.activity === "GRAMMAR")).toHaveLength(1);
  });

  it.each([30, 45, 60, 75, 90, 120, 180])("never exceeds a %i-minute budget", (budget) => {
    for (const diagnosticCompleted of [true, false]) {
      const plan = buildDailyPlan({ ...base, budgetMinutes: budget, diagnosticCompleted });
      expect(planTotal(plan)).toBeLessThanOrEqual(budget);
      expect(plan.every((p) => p.minutes >= 5 && p.minutes % 5 === 0)).toBe(true);
    }
  });

  it("returns an empty plan for an impossible budget", () => {
    expect(buildDailyPlan({ ...base, budgetMinutes: 3 })).toEqual([]);
  });

  it("fitToBudget trims and drops blocks rather than overflowing", () => {
    const items = [10, 10, 10].map((m, i) => ({ activity: "GRAMMAR" as const, skillCode: `s${i}`, patternKey: null, minutes: m, priorityScore: null, reason: "r", reasonUz: "r" }));
    expect(planTotal(fitToBudget(items, 12))).toBeLessThanOrEqual(12);
  });

  it("sizes sessions from minutes within sensible bounds", () => {
    expect(exercisesForMinutes(15)).toBe(12);
    expect(exercisesForMinutes(1)).toBe(4);
    expect(exercisesForMinutes(60)).toBe(15);
  });
});
