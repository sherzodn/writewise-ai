import { describe, expect, it } from "vitest";
import { applyObservation, deriveMasteryState, EMPTY_EVIDENCE, isProvisional, type SkillEvidence } from "@/domain/mastery";

function run(scores: number[], days: string[] | ((i: number) => string), difficulty = 3): SkillEvidence {
  return scores.reduce<SkillEvidence>(
    (e, score, i) => applyObservation(e, { score, difficulty, day: typeof days === "function" ? days(i) : days[i] }),
    EMPTY_EVIDENCE,
  );
}

describe("mastery", () => {
  it("is NOT_ASSESSED with no evidence (never inferred from missing data)", () => {
    expect(deriveMasteryState(EMPTY_EVIDENCE)).toBe("NOT_ASSESSED");
  });

  it("never marks mastery after one correct answer", () => {
    const e = run([1], ["2026-12-01"]);
    expect(e.proficiency).toBe(1);
    expect(deriveMasteryState(e)).toBe("DEVELOPING");
    expect(isProvisional(e)).toBe(true);
  });

  it("caps at STRONG with many correct answers on a single day", () => {
    const e = run(Array(20).fill(1), () => "2026-12-01");
    expect(e.distinctDays).toBe(1);
    expect(deriveMasteryState(e)).toBe("STRONG");
  });

  it("reaches MASTERED only with enough evidence across ≥3 days and a strong recent run", () => {
    const e = run(Array(15).fill(1), (i) => `2026-12-0${1 + Math.floor(i / 5)}`);
    expect(e.distinctDays).toBe(3);
    expect(deriveMasteryState(e)).toBe("MASTERED");
  });

  it("drops out of MASTERED when recent answers are weak", () => {
    const e = run([...Array(15).fill(1), 0, 0, 0], (i) => `2026-12-0${1 + Math.floor(i / 5)}`);
    expect(deriveMasteryState(e)).not.toBe("MASTERED");
  });

  it("uses a plain mean during warm-up, then an EWMA", () => {
    const e = run([1, 0, 1], ["d1", "d1", "d1"]);
    expect(e.proficiency).toBeCloseTo(0.667, 2);
    const f = applyObservation(run([1, 1, 1, 1], () => "d1"), { score: 0, difficulty: 3, day: "d1" });
    expect(f.proficiency).toBeCloseTo(0.75, 2);
  });

  it("moves more for an easy item answered wrongly than a hard one", () => {
    const base = run([1, 1, 1, 1], () => "d1");
    const easyWrong = applyObservation(base, { score: 0, difficulty: 1, day: "d1" });
    const hardWrong = applyObservation(base, { score: 0, difficulty: 5, day: "d1" });
    expect(easyWrong.proficiency!).toBeLessThan(hardWrong.proficiency!);
  });

  it("keeps only the last 10 recent scores and counts distinct days", () => {
    const e = run(Array(12).fill(0.5), (i) => (i < 6 ? "a" : "b"));
    expect(e.recentScores).toHaveLength(10);
    expect(e.distinctDays).toBe(2);
    expect(e.evidenceCount).toBe(12);
  });

  it("maps proficiency to the documented bands once evidence is sufficient", () => {
    expect(deriveMasteryState(run([0, 0, 0, 0, 0, 1], () => "d"))).toBe("BEGINNER");
    expect(deriveMasteryState(run([1, 1, 0, 1, 0, 0], () => "d"))).toBe("DEVELOPING");
  });
});
