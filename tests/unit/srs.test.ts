import { describe, expect, it } from "vitest";
import { INITIAL_SRS_STATE, SRS_CONFIG, scheduleReview, type SrsState } from "@/domain/srs";
import { DAY_MS } from "@/domain/dates";

const now = new Date("2026-12-09T08:00:00Z");
const days = (d: Date) => Math.round((d.getTime() - now.getTime()) / DAY_MS * 100) / 100;

describe("scheduleReview", () => {
  it("AGAIN on a new card schedules it for tomorrow and keeps it learning", () => {
    const r = scheduleReview(INITIAL_SRS_STATE, "AGAIN", now);
    expect(r.intervalDays).toBe(1);
    expect(days(r.dueAt)).toBe(1);
    expect(r.status).toBe("LEARNING");
    expect(r.lapses).toBe(0); // a never-learned card is not a lapse
    expect(r.ease).toBeCloseTo(2.3);
  });

  it("GOOD steps through 1 → 3 days, then multiplies by ease", () => {
    const a = scheduleReview(INITIAL_SRS_STATE, "GOOD", now);
    expect([a.intervalDays, a.status]).toEqual([1, "LEARNING"]);
    const b = scheduleReview(a, "GOOD", now);
    expect([b.intervalDays, b.status]).toEqual([3, "REVIEW"]);
    const c = scheduleReview(b, "GOOD", now);
    expect(c.intervalDays).toBeCloseTo(7.5);
    expect(days(c.dueAt)).toBeCloseTo(7.5);
  });

  it("EASY on a new card graduates straight to the second step", () => {
    const r = scheduleReview(INITIAL_SRS_STATE, "EASY", now);
    expect(r.intervalDays).toBe(3);
    expect(r.status).toBe("REVIEW");
    expect(r.ease).toBeCloseTo(2.65);
  });

  it("AGAIN on a review card is a lapse: relearning, interval reset, ease down", () => {
    const review: SrsState = { status: "REVIEW", intervalDays: 20, ease: 2.5, consecutiveCorrect: 5, lapses: 0 };
    const r = scheduleReview(review, "AGAIN", now);
    expect(r).toMatchObject({ status: "RELEARNING", intervalDays: 1, lapses: 1, consecutiveCorrect: 0 });
    const back = scheduleReview(r, "GOOD", now);
    expect(back.status).toBe("RELEARNING");
    expect(back.intervalDays).toBe(1);
  });

  it("DIFFICULT grows the interval slowly and never shrinks it", () => {
    const review: SrsState = { status: "REVIEW", intervalDays: 10, ease: 2.5, consecutiveCorrect: 4, lapses: 0 };
    const r = scheduleReview(review, "DIFFICULT", now);
    expect(r.intervalDays).toBeCloseTo(12);
    expect(r.ease).toBeCloseTo(2.35);
  });

  it("clamps ease and interval to configured bounds", () => {
    let s: SrsState = { status: "REVIEW", intervalDays: 100, ease: 1.35, consecutiveCorrect: 9, lapses: 3 };
    s = scheduleReview(s, "AGAIN", now);
    expect(s.ease).toBe(SRS_CONFIG.minEase);
    const big = scheduleReview({ status: "REVIEW", intervalDays: 150, ease: 3, consecutiveCorrect: 9, lapses: 0 }, "EASY", now);
    expect(big.intervalDays).toBe(SRS_CONFIG.maxIntervalDays);
    expect(big.ease).toBe(SRS_CONFIG.maxEase);
  });
});
