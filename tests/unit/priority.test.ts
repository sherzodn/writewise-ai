import { describe, expect, it } from "vitest";
import { computeFactors, computePriority, PRIORITY_POLICY, rankPriorities, validateWeights, type SkillPriorityInput } from "@/domain/priority";

const now = new Date("2026-12-09T08:00:00Z");
const base: SkillPriorityInput = {
  skillCode: "grammar.articles",
  skillName: "Articles",
  skillNameUz: "Artikllar",
  ieltsImportance: 0.8,
  prerequisiteWeight: 0.8,
  recentScores: [1, 1, 1, 1, 1],
  evidenceCount: 10,
  lastPracticedAt: now,
  weightedRecentMistakes: 0,
  recentAttempts: 10,
};

describe("priority", () => {
  it("weights sum to 1 and match the documented policy", () => {
    expect(() => validateWeights(PRIORITY_POLICY.weights)).not.toThrow();
    expect(PRIORITY_POLICY.weights).toEqual({ errorFrequency: 0.35, recentWeakness: 0.25, ieltsImportance: 0.2, reviewDue: 0.1, prerequisite: 0.1 });
    expect(() => validateWeights({ ...PRIORITY_POLICY.weights, errorFrequency: 0.5 })).toThrow();
  });

  it("computes the exact weighted score", () => {
    const p = computePriority({ ...base, recentScores: [0.5, 0.5, 0.5, 0.5, 0.5], weightedRecentMistakes: 6.5, recentAttempts: 10 }, now);
    // errorFrequency = 6.5/13 = .5 ; weakness = .5 ; importance .8 ; reviewDue 0 ; prereq .8
    expect(p.score).toBeCloseTo(0.35 * 0.5 + 0.25 * 0.5 + 0.2 * 0.8 + 0 + 0.1 * 0.8, 3);
  });

  it("treats an unassessed skill as neutral (0.5), not weak, and says so", () => {
    const p = computePriority({ ...base, evidenceCount: 0, recentScores: [], lastPracticedAt: null, recentAttempts: 0 }, now);
    expect(p.factors.recentWeakness).toBe(0.5);
    expect(p.factors.reviewDue).toBe(1);
    expect(p.reason).toMatch(/not been assessed/);
  });

  it("uses an error RATE with a prior, so many attempts don't inflate priority (fairness)", () => {
    const heavy = computeFactors({ ...base, weightedRecentMistakes: 10, recentAttempts: 100 }, now);
    const light = computeFactors({ ...base, weightedRecentMistakes: 3, recentAttempts: 6 }, now);
    expect(heavy.errorFrequency).toBeLessThan(light.errorFrequency);
    const single = computeFactors({ ...base, weightedRecentMistakes: 1, recentAttempts: 1 }, now);
    expect(single.errorFrequency).toBe(0.25); // prior keeps one mistake from saturating
  });

  it("saturates reviewDue after 7 days", () => {
    const f = computeFactors({ ...base, lastPracticedAt: new Date(now.getTime() - 14 * 86_400_000) }, now);
    expect(f.reviewDue).toBe(1);
    const g = computeFactors({ ...base, lastPracticedAt: new Date(now.getTime() - 3.5 * 86_400_000) }, now);
    expect(g.reviewDue).toBeCloseTo(0.5);
  });

  it("explains the dominant factor", () => {
    const p = computePriority({ ...base, weightedRecentMistakes: 10, recentAttempts: 2 }, now);
    expect(p.reason).toMatch(/appeared repeatedly/);
    const q = computePriority({ ...base, recentScores: [0, 0, 0.2, 0, 0] }, now);
    expect(q.reason).toMatch(/recent accuracy here is 4%/);
  });

  it("ranks deterministically", () => {
    const a = { skillCode: "b", score: 0.5 } as never;
    const b = { skillCode: "a", score: 0.5 } as never;
    const c = { skillCode: "c", score: 0.9 } as never;
    expect(rankPriorities([a, b, c]).map((x: { skillCode: string }) => x.skillCode)).toEqual(["c", "a", "b"]);
  });
});
