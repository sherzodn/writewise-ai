import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  applyWeekFocus,
  checkpointDue,
  curriculumIssues,
  dayDiff,
  mockExamDue,
  mockWritingBand,
  programmeDay,
  weekFocus,
  weekOfDay,
  weekWindow,
  type SkillEvidence,
} from "@/domain/curriculum";
import { CURRICULUM } from "@/content/curriculum";
import { loadContent } from "@/content";
import { TASK1_QUESTION_TYPES, TASK2_QUESTION_TYPES } from "@/content/schema";
import { buildDailyPlan, planTotal, type PlanInput } from "@/domain/daily-plan";
import { buildWeeklyReport, type WeekStats } from "@/domain/weekly-report";
import { recommendLanguageMode, type LanguageEvidence } from "@/domain/language-mode";
import type { SkillPriority } from "@/domain/priority";

const ev = (skillCode: string, evidenceCount: number, recentMean: number | null, practiceEnabled = true): SkillEvidence => ({
  skillCode,
  evidenceCount,
  recentMean,
  practiceEnabled,
});

describe("programme calendar", () => {
  it("counts local days across month and year boundaries", () => {
    expect(dayDiff("2026-12-30", "2027-01-02")).toBe(3);
    expect(addLocalDays("2027-02-27", 2)).toBe("2027-03-01");
    expect(programmeDay(null, "2027-01-01")).toBeNull();
    expect(programmeDay("2026-12-09", "2026-12-09")).toBe(1);
    expect(programmeDay("2026-12-09", "2027-01-07")).toBe(30);
  });

  it("maps days to 13 weeks, with every day after 90 in week 13", () => {
    expect([1, 7, 8, 30, 84, 85, 90, 120].map(weekOfDay)).toEqual([1, 1, 2, 5, 12, 13, 13, 13]);
    expect(weekWindow("2026-12-09", 2)).toEqual({ startDay: "2026-12-16", endDay: "2026-12-22" });
  });

  it("curriculum content is complete and consistent", () => {
    const content = loadContent();
    const skills = new Set(content.skills.map((s) => s.code));
    const types = new Set<string>([...TASK1_QUESTION_TYPES, ...TASK2_QUESTION_TYPES]);
    expect(curriculumIssues(CURRICULUM, skills, types)).toEqual([]);
    // Checkpoints fall in weeks 5, 9 and 13, whose objectives mention them.
    for (const [week, day] of [[5, 30], [9, 60], [13, 90]]) {
      expect(weekOfDay(day)).toBe(week);
      expect(CURRICULUM[week - 1].title).toMatch(/Checkpoint/);
    }
  });

  it("has full-length mock Task 2 prompts for every question type, kept out of practice", () => {
    const mocks = loadContent().writingPrompts.filter((w) => w.mockOnly);
    expect(new Set(mocks.map((m) => m.questionType))).toEqual(new Set(TASK2_QUESTION_TYPES));
    expect(mocks.every((m) => m.minWords === 250 && m.timeMinutes === 40 && !m.isDiagnostic)).toBe(true);
  });
});

describe("week focus and remediation", () => {
  const evidence = [
    ev("grammar.articles", 12, 0.45), // week 1 skill, still weak → carried over
    ev("grammar.subject_verb_agreement", 10, 0.9),
    ev("grammar.verb_tenses", 3, 0.2), // too little evidence to call weak
    ev("grammar.relative_clauses", 6, 0.7),
    ev("grammar.passive_voice", 6, 0.55),
    ev("paragraph.development", 20, 0.3, false), // not practice-enabled: never carried into the plan
  ];

  it("adds weak earlier skills (enough evidence, below 60%) to the current week", () => {
    const f = weekFocus(CURRICULUM, 4, evidence);
    expect(f.skills.slice(0, 3)).toEqual(["grammar.relative_clauses", "grammar.passive_voice", "sentence.construction"]);
    expect(f.carriedOver).toEqual(["grammar.articles"]);
  });

  it("adaptive weeks pick the weakest measured skills and never infer weakness without evidence", () => {
    expect(weekFocus(CURRICULUM, 11, evidence).skills.slice(0, 2)).toEqual(["grammar.articles", "grammar.passive_voice"]);
    expect(weekFocus(CURRICULUM, 11, []).skills).toEqual([]);
  });

  it("raises focus skills in the ranking and says why", () => {
    const p = (skillCode: string, score: number): SkillPriority => ({
      skillCode,
      score,
      factors: {} as SkillPriority["factors"],
      reason: "base",
      reasonUz: "asos",
    });
    const ranked = applyWeekFocus([p("grammar.prepositions", 0.6), p("grammar.articles", 0.5)], { skills: ["grammar.articles"], carriedOver: [] }, "Week X");
    expect(ranked[0].skillCode).toBe("grammar.articles");
    expect(ranked[0].score).toBeCloseTo(0.65);
    expect(ranked[0].reason).toMatch(/^This week's focus \(Week X\)/);
  });
});

describe("checkpoints, mock exams and the mock band", () => {
  it("makes checkpoints due from days 30, 60 and 90 until finished", () => {
    expect(checkpointDue(29, [])).toBeNull();
    expect(checkpointDue(30, [])).toBe(1);
    expect(checkpointDue(65, [1])).toBe(2);
    expect(checkpointDue(65, [])).toBe(1); // a missed checkpoint is still taken first
    expect(checkpointDue(100, [1, 2, 3])).toBeNull();
    expect(checkpointDue(null, [])).toBeNull();
  });

  it("plans a mock exam only when it fits the budget and the week asks for one", () => {
    const base = { day: 72, week: CURRICULUM[10], checkpointNeedsMock: false, mocksSubmittedThisWeek: 0, budgetMinutes: 90 };
    expect(mockExamDue(base)).toBe(true);
    expect(mockExamDue({ ...base, mocksSubmittedThisWeek: 1 })).toBe(false);
    expect(mockExamDue({ ...base, budgetMinutes: 45 })).toBe(false);
    expect(mockExamDue({ ...base, week: CURRICULUM[2] })).toBe(false);
    expect(mockExamDue({ ...base, week: CURRICULUM[2], checkpointNeedsMock: true })).toBe(true);
  });

  it("weights Task 2 twice and rounds to the nearest half band", () => {
    expect(mockWritingBand(6, 7)).toBe(6.5); // 6.67
    expect(mockWritingBand(6, 6)).toBe(6);
    expect(mockWritingBand(5.5, 6)).toBe(6); // 5.83
    expect(mockWritingBand(7, 6)).toBe(6.5); // 6.33
    expect(mockWritingBand(6.5, 6)).toBe(6); // 6.17
    expect(mockWritingBand(6, null)).toBeNull();
  });
});

describe("daily plan v3 with the programme", () => {
  const input = (over: Partial<PlanInput> = {}): PlanInput => ({
    budgetMinutes: 90,
    diagnosticCompleted: true,
    vocabDue: 10,
    vocabNewAvailable: 10,
    grammar: [{ skillCode: "grammar.articles", score: 0.5, factors: {} as SkillPriority["factors"], reason: "r", reasonUz: "r" }],
    collocation: null,
    sentence: null,
    activeMistakes: [{ patternKey: "p", title: "t", occurrenceCount: 2 }],
    writingAvailable: true,
    programme: { week: 5, weekTitle: "W5", writingFocus: "Task 2 (opinion)", checkpointDue: null, mockDue: false },
    ...over,
  });

  it("checkpoint day with 90 minutes: retest 30 + mock 60, nothing else", () => {
    const plan = buildDailyPlan(input({ programme: { week: 5, weekTitle: "W5", writingFocus: null, checkpointDue: 1, mockDue: true } }));
    expect(plan.map((p) => [p.activity, p.minutes])).toEqual([
      ["CHECKPOINT", 30],
      ["MOCK_EXAM", 60],
    ]);
  });

  it("mock day: the mock replaces the writing block and the rest fits in the remaining time", () => {
    const plan = buildDailyPlan(input({ programme: { week: 11, weekTitle: "W11", writingFocus: null, checkpointDue: null, mockDue: true } }));
    expect(plan[0]).toMatchObject({ activity: "MOCK_EXAM", minutes: 60 });
    expect(plan.some((p) => p.activity === "WRITING" || p.activity === "PARAGRAPH")).toBe(false);
    expect(planTotal(plan)).toBeLessThanOrEqual(90);
  });

  it("never exceeds smaller budgets and skips a mock that does not fit", () => {
    for (const budget of [30, 45, 60, 75, 120]) {
      const plan = buildDailyPlan(input({ budgetMinutes: budget, programme: { week: 5, weekTitle: "W5", writingFocus: null, checkpointDue: 1, mockDue: budget >= 60 } }));
      expect(planTotal(plan)).toBeLessThanOrEqual(budget);
      expect(plan[0].activity).toBe("CHECKPOINT");
      expect(plan.some((p) => p.activity === "MOCK_EXAM")).toBe(budget >= 90);
    }
  });

  it("names the week's writing focus in the writing block", () => {
    const writing = buildDailyPlan(input()).find((p) => p.activity === "WRITING")!;
    expect(writing.reason).toContain("This week: Task 2 (opinion).");
    expect(writing.reasonUz).toContain("Shu hafta: Task 2 (opinion).");
  });
});

describe("weekly report", () => {
  const stats = (over: Partial<WeekStats> = {}): WeekStats => ({
    week: 2,
    startDay: "2026-12-16",
    endDay: "2026-12-22",
    daysElapsed: 7,
    focusTitle: "Tenses",
    nextWeekTitle: "Core sentence patterns",
    plan: { plannedMinutes: 630, doneMinutes: 600, itemsPlanned: 42, itemsDone: 40 },
    activeDays: 7,
    closed: { attempts: 100, correct: 80 },
    vocab: { reviews: 60, recalled: 55 },
    collocations: { reviews: 30, recalled: 25 },
    open: { attempts: 10, meanScore: 0.8 },
    writing: { submissions: 2, evaluations: [] },
    mocks: { submitted: 0, bands: [] },
    skills: [],
    mistakes: { occurrences: 5, top: [{ patternKey: "a", title: "Articles", count: 2 }], newPatterns: 1 },
    ...over,
  });

  it("a good week gets one encouraging recommendation that names next week", () => {
    const r = buildWeeklyReport(stats());
    expect(r.recommendations).toHaveLength(1);
    expect(r.recommendations[0].en).toContain("Core sentence patterns");
    expect(r.completionRate).toBeCloseTo(600 / 630);
  });

  it("flags low completion, a recurring mistake, a weak skill and missing writing (at most three)", () => {
    const r = buildWeeklyReport(
      stats({
        plan: { plannedMinutes: 630, doneMinutes: 200, itemsPlanned: 42, itemsDone: 12 },
        mistakes: { occurrences: 9, top: [{ patternKey: "a", title: "Articles", count: 5 }], newPatterns: 0 },
        skills: [{ code: "grammar.articles", name: "Articles", nameUz: "Artikllar", before: 0.5, after: 0.45, evidenceAdded: 6 }],
        writing: { submissions: 0, evaluations: [] },
      }),
    );
    expect(r.recommendations).toHaveLength(3);
    expect(r.recommendations[0].en).toMatch(/32%/);
    expect(r.recommendations[1].en).toMatch(/"Articles" \(5×\)/);
    expect(r.recommendations[2].en).toMatch(/Articles is about 45% \(from 6 answers this week\)/);
    expect(r.recommendations.every((x) => x.uz.length > 10)).toBe(true);
    expect(r.declined.map((s) => s.code)).toEqual(["grammar.articles"]);
  });

  it("does not complain about missing writing before the week is over", () => {
    const r = buildWeeklyReport(stats({ daysElapsed: 3, writing: { submissions: 0, evaluations: [] } }));
    expect(r.recommendations.some((x) => /did not write/.test(x.en))).toBe(false);
  });
});

describe("language-mode recommendation", () => {
  const e = (over: Partial<LanguageEvidence> = {}): LanguageEvidence => ({
    mode: "BILINGUAL",
    programmeDay: 20,
    daysInMode: 20,
    daysSinceDismissed: null,
    recentAttempts: 50,
    recentAccuracy: 0.8,
    ...over,
  });

  it("suggests one step towards English on strong recent performance", () => {
    expect(recommendLanguageMode(e())?.mode).toBe("ENGLISH_DOMINANT");
    expect(recommendLanguageMode(e({ mode: "ENGLISH_DOMINANT", programmeDay: 40, recentAttempts: 70, recentAccuracy: 0.85 }))?.mode).toBe("IMMERSION");
  });

  it("needs enough evidence, time in the mode and programme time; respects 'Not now'", () => {
    expect(recommendLanguageMode(e({ recentAttempts: 30 }))).toBeNull();
    expect(recommendLanguageMode(e({ daysInMode: 10 }))).toBeNull();
    expect(recommendLanguageMode(e({ programmeDay: 10 }))).toBeNull();
    expect(recommendLanguageMode(e({ daysSinceDismissed: 3 }))).toBeNull();
    expect(recommendLanguageMode(e({ recentAccuracy: null }))).toBeNull();
    expect(recommendLanguageMode(e({ mode: "IMMERSION", recentAccuracy: 0.95 }))).toBeNull();
  });

  it("suggests more support when accuracy drops in an English-heavy mode, never below bilingual", () => {
    expect(recommendLanguageMode(e({ mode: "IMMERSION", daysInMode: 8, recentAttempts: 25, recentAccuracy: 0.5 }))).toMatchObject({
      mode: "ENGLISH_DOMINANT",
      direction: "more_support",
    });
    expect(recommendLanguageMode(e({ mode: "BILINGUAL", recentAccuracy: 0.3 }))).toBeNull();
  });
});
