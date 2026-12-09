import { describe, expect, it } from "vitest";
import { describeVisual, seriesFacts, Task1VisualSchema, visualConsistencyIssues, type Task1Visual } from "@/domain/task1-visual";
import {
  checkOpenEvaluation,
  containsForm,
  countSentences,
  OPEN_POLICY,
  openTasksForMinutes,
  precheckOpenResponse,
  rubricScore,
  selectOpenTask,
  targetDifficulty,
  verdictFor,
  type OpenCandidate,
  type RubricItem,
} from "@/domain/open-production";
import { collocationQualities, judgeCollocationRecall } from "@/domain/collocation-recall";
import { buildDailyPlan, planTotal, sentenceGymReady, type PlanInput } from "@/domain/daily-plan";
import type { SkillPriority } from "@/domain/priority";
import { loadContent } from "@/content";
import { DAY_MS } from "@/domain/dates";

// ───────────── Task 1 visuals ─────────────

const line: Task1Visual = {
  kind: "line",
  title: "Trips per day in Greenford",
  unit: "thousand trips",
  xLabel: "Year",
  yLabel: "Trips",
  categories: ["2000", "2010", "2020"],
  series: [
    { name: "Car", values: [120, 142, 110] },
    { name: "Bicycle", values: [8, 20, 45] },
  ],
};

describe("Task 1 visual data", () => {
  it("every Task 1 prompt in the content bank has a valid visual of the matching kind", () => {
    const { writingPrompts } = loadContent();
    const t1 = writingPrompts.filter((w) => w.taskType === "TASK1");
    expect(new Set(t1.map((w) => w.visual!.kind))).toEqual(new Set(["line", "bar", "pie", "table", "process", "map", "mixed"]));
    for (const w of t1) expect(Task1VisualSchema.safeParse(w.visual).success).toBe(true);
  });

  it("rejects inconsistent data", () => {
    expect(visualConsistencyIssues({ ...line, series: [{ name: "Car", values: [1, 2] }] })).toHaveLength(1);
    expect(
      visualConsistencyIssues({ kind: "pie", title: "Energy mix", unit: "%", charts: [{ label: "2000", slices: [{ name: "A", value: 60 }, { name: "B", value: 30 }] }] }),
    ).toEqual(['pie "2000" sums to 90, not 100']);
    expect(
      visualConsistencyIssues({
        kind: "map",
        title: "Village plan",
        compass: true,
        maps: [
          { label: "1990", features: [{ name: "Park", type: "green", x: 90, y: 0, w: 20, h: 10 }, { name: "Road", type: "road", x: 0, y: 0, w: 10, h: 10 }] },
          { label: "Now", features: [{ name: "Park", type: "green", x: 0, y: 0, w: 20, h: 10 }, { name: "Road", type: "road", x: 0, y: 50, w: 10, h: 10 }] },
        ],
      }),
    ).toEqual(['feature "Park" in "1990" is outside the plan']);
    expect(Task1VisualSchema.safeParse({ ...line, series: [{ name: "Car", values: [1] }] }).success).toBe(false);
  });

  it("computes key facts from the data (no estimation from a picture)", () => {
    expect(seriesFacts(line)).toEqual([
      "Car: 120 thousand trips in 2000 → 110 thousand trips in 2020 (-8.33%); highest 142 thousand trips (2010); lowest 110 thousand trips (2020).",
      "Bicycle: 8 thousand trips in 2000 → 45 thousand trips in 2020 (+462.5%); highest 45 thousand trips (2020); lowest 8 thousand trips (2000).",
    ]);
    const text = describeVisual(line);
    expect(text).toContain("| Year | Car | Bicycle |");
    expect(text).toContain("| 2010 | 142 | 20 |");
  });

  it("describes map changes as removed / added / kept", () => {
    const map = loadContent().writingPrompts.find((w) => w.visual?.kind === "map")!.visual!;
    const text = describeVisual(map);
    expect(text).toContain("- Removed: Farmland, Shop");
    expect(text).toContain("- Added: Housing estate, Car park, Supermarket, Sports field");
    expect(text).toMatch(/Forest \(green, north(-east)?, about \d+% of the area\)/);
  });
});

// ───────────── Open production ─────────────

const rubric: RubricItem[] = [
  { id: "target_use", label: "Target", description: "Uses the target accurately", weight: 2 },
  { id: "accuracy", label: "Accuracy", description: "Grammar is accurate", weight: 2 },
  { id: "meaning", label: "Meaning", description: "Clear meaning", weight: 1 },
];
const answer = "Plastic waste poses a serious threat to marine wildlife and informations about it is limited.";
const wire = (over: Record<string, unknown> = {}) => ({
  rubric: [
    { id: "target_use", rating: "MET", comment: "ok" },
    { id: "accuracy", rating: "PARTLY", comment: "one error" },
    { id: "meaning", rating: "MET", comment: "clear" },
  ],
  errors: [{ original: "informations", category: "GRAMMAR", explanation: "Uncountable.", explanationUz: "Sanalmaydi.", corrected: "information", patternKey: null }],
  feedback: "Good use of the collocation.",
  feedbackUz: "Yaxshi.",
  improvedVersion: null,
  ...over,
});

describe("open production marking", () => {
  it("computes the score and verdict on the server from rubric ratings and weights", () => {
    const r = checkOpenEvaluation(wire(), { rubric, response: answer });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.score).toBe(0.8); // (2·1 + 2·0.5 + 1·1) / 5
    expect(r.value.verdict).toBe("MEETS");
    expect(r.value.ratings.map((x) => x.id)).toEqual(["target_use", "accuracy", "meaning"]);
    expect(verdictFor(0.79)).toBe("PARTLY");
    expect(verdictFor(OPEN_POLICY.partlyAt - 0.01)).toBe("NOT_YET");
    expect(rubricScore(rubric, new Map())).toBe(0);
  });

  it("rejects missing, unknown or duplicate rubric ids and empty feedback", () => {
    const missing = checkOpenEvaluation(wire({ rubric: wire().rubric.slice(0, 2) }), { rubric, response: answer });
    expect(missing).toMatchObject({ ok: false });
    const unknown = checkOpenEvaluation(wire({ rubric: [...wire().rubric, { id: "style", rating: "MET", comment: "" }] }), { rubric, response: answer });
    expect(unknown).toMatchObject({ ok: false });
    expect(checkOpenEvaluation(wire({ feedback: " " }), { rubric, response: answer })).toMatchObject({ ok: false });
    expect(checkOpenEvaluation({ rubric: "nope" }, { rubric, response: answer })).toMatchObject({ ok: false });
  });

  it("drops errors that do not quote the student's text, and rejects mostly-invented errors", () => {
    const invented = { original: "he go to school", category: "GRAMMAR", explanation: "x", explanationUz: "x", corrected: "he goes", patternKey: null };
    const one = checkOpenEvaluation(wire({ errors: [...wire().errors, invented] }), { rubric, response: answer });
    expect(one.ok && one.value.errors.length).toBe(1);
    expect(one.ok && one.value.droppedItems).toBe(1);
    const most = checkOpenEvaluation(wire({ errors: [invented, invented, wire().errors[0]] }), { rubric, response: answer });
    expect(most).toMatchObject({ ok: false });
  });

  it("pre-checks length, sentence count, required forms and copying without any AI call", () => {
    const task = { kind: "SENTENCE_COMBINING" as const, minWords: 8, maxWords: 45, maxSentences: 1, requiredAny: [["although", "despite"]], inputs: ["Cars are expensive.", "They are cheap to run."] };
    expect(precheckOpenResponse(task, "Cars are expensive. They are cheap to run.")).toEqual([
      "Write ONE sentence: combine the ideas instead of listing them.",
      "Use “although” (any correct form) in your answer.",
      "Rewrite the ideas in your own sentence instead of copying the input.",
    ]);
    expect(precheckOpenResponse(task, "Although electric cars are expensive to buy, they are cheap to run.")).toEqual([]);
    expect(precheckOpenResponse(task, "Too short")[0]).toMatch(/at least 8 words/);
    expect(countSentences("One idea, two clauses. Another one! A third?")).toBe(3);
  });

  it("matches required forms as whole words only", () => {
    expect(containsForm("Sea levels posed a threat to towns", "posed a threat")).toBe(true);
    expect(containsForm("Sea levels posed  a\nthreat", "posed a threat")).toBe(true);
    expect(containsForm("The plan was proposed a year ago", "posed")).toBe(false);
    expect(containsForm("Fluctuations were large", "fluctuation")).toBe(false);
  });

  it("every content task's model answers pass its own pre-check", () => {
    for (const t of loadContent().openTasks) {
      for (const a of t.modelAnswers) expect(precheckOpenResponse(t, a), t.id).toEqual([]);
    }
  });
});

describe("open task selection", () => {
  const now = new Date("2026-12-09T08:00:00Z");
  const none = { evidenceCount: 0, recentMean: null };
  const c = (id: string, difficulty: number, over: Partial<OpenCandidate> = {}): OpenCandidate => ({ id, kind: "WORD_SENTENCE", difficulty, skill: none, inDeck: false, ...over });

  it("never infers level from missing data: no evidence targets a moderate difficulty", () => {
    expect(targetDifficulty(none)).toBe(2);
    expect(targetDifficulty({ evidenceCount: 5, recentMean: 0.9 })).toBe(4);
    expect(targetDifficulty({ evidenceCount: 2, recentMean: 0.9 })).toBe(3); // one good streak is not enough to jump
    expect(targetDifficulty({ evidenceCount: 6, recentMean: 0.3 })).toBe(2);
  });

  it("prefers the target difficulty, then unseen tasks, then a different kind, then SRS-deck items", () => {
    const tasks = [c("a", 4), c("b", 2), c("c", 2, { inDeck: true }), c("d", 2, { kind: "SENTENCE_COMBINING" })];
    expect(selectOpenTask(tasks, new Map(), now)?.id).toBe("c");
    expect(selectOpenTask(tasks, new Map(), now, "WORD_SENTENCE")?.id).toBe("d");
    const history = new Map([["c", { count: 1, lastAt: new Date(now.getTime() - 5 * DAY_MS) }]]);
    expect(selectOpenTask(tasks, history, now)?.id).toBe("b");
  });

  it("skips tasks done in the last few days unless nothing else is left", () => {
    const recent = new Map([["b", { count: 1, lastAt: new Date(now.getTime() - DAY_MS) }]]);
    expect(selectOpenTask([c("b", 2), c("z", 5)], recent, now)?.id).toBe("z");
    expect(selectOpenTask([c("b", 2)], recent, now)?.id).toBe("b");
    expect(selectOpenTask([], recent, now)).toBeNull();
  });

  it("converts plan minutes into a bounded number of tasks", () => {
    expect(openTasksForMinutes(15, 150)).toBe(6);
    expect(openTasksForMinutes(25, 900)).toBe(2);
    expect(openTasksForMinutes(5, 1800)).toBe(1);
    expect(openTasksForMinutes(90, 60)).toBe(8);
  });
});

// ───────────── Collocation recall ─────────────

describe("collocation recall", () => {
  const item = {
    phrase: "pose a threat to",
    acceptedAnswers: ["pose", "present"],
    wrongAlternatives: ["make a threat to", "give a threat to"],
    example: "Rising sea levels pose a threat to coastal communities.",
  };

  it("judges answers and limits self-ratings accordingly", () => {
    expect(judgeCollocationRecall("Pose", item)).toBe("correct");
    expect(judgeCollocationRecall("present", item)).toBe("correct");
    expect(judgeCollocationRecall("pose a threat", item)).toBe("correct");
    expect(judgeCollocationRecall("make", item)).toBe("known_error");
    expect(judgeCollocationRecall("make a threat to", item)).toBe("known_error");
    expect(judgeCollocationRecall("posed", item)).toBe("wrong_form");
    expect(judgeCollocationRecall("cause", item)).toBe("incorrect");
    expect(judgeCollocationRecall("", item)).toBe("incorrect");
    expect(collocationQualities("correct")).toEqual(["AGAIN", "DIFFICULT", "GOOD", "EASY"]);
    expect(collocationQualities("wrong_form")).toEqual(["AGAIN", "DIFFICULT"]);
    expect(collocationQualities("known_error")).toEqual(["AGAIN"]);
  });

  it("every content collocation accepts its own answers and flags its listed wrong alternatives", () => {
    for (const col of loadContent().collocations) {
      for (const a of col.acceptedAnswers) expect(judgeCollocationRecall(a, col), `${col.id}: ${a}`).toBe("correct");
      for (const w of col.wrongAlternatives) expect(judgeCollocationRecall(w, col), `${col.id}: ${w}`).toBe("known_error");
    }
  });
});

// ───────────── Daily plan v2 ─────────────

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

describe("daily plan v2 (Phase 3 activities)", () => {
  it("uses collocation SRS when cards are reviewable, practice otherwise", () => {
    const srs = buildDailyPlan({ ...base, collocationCards: { due: 3, newAvailable: 10 } });
    expect(srs.find((i) => i.activity === "COLLOCATION_SRS")?.minutes).toBe(10);
    expect(srs.some((i) => i.activity === "COLLOCATIONS")).toBe(false);
    const none = buildDailyPlan({ ...base, collocationCards: { due: 0, newAvailable: 0 } });
    expect(none.some((i) => i.activity === "COLLOCATIONS")).toBe(true);
  });

  it("scaffolds first: the Sentence Gym needs enough accurate closed evidence", () => {
    expect(sentenceGymReady(undefined)).toBe(false);
    expect(sentenceGymReady({ evidenceCount: 0, recentMean: null })).toBe(false);
    expect(sentenceGymReady({ evidenceCount: 3, recentMean: 0.9 })).toBe(false);
    expect(sentenceGymReady({ evidenceCount: 6, recentMean: 0.5 })).toBe(false);
    expect(sentenceGymReady({ evidenceCount: 6, recentMean: 0.7 })).toBe(true);
    const ready = buildDailyPlan({ ...base, sentenceGymAvailable: true, sentenceEvidence: { evidenceCount: 6, recentMean: 0.7 } });
    expect(ready.map((i) => i.activity)).toContain("SENTENCE_GYM");
    expect(ready.map((i) => i.activity)).not.toContain("SENTENCE");
    const noAi = buildDailyPlan({ ...base, sentenceGymAvailable: false, sentenceEvidence: { evidenceCount: 6, recentMean: 0.7 } });
    expect(noAi.map((i) => i.activity)).toContain("SENTENCE");
  });

  it("alternates full writing with the Paragraph Lab", () => {
    const recent = buildDailyPlan({ ...base, paragraphLabAvailable: true, daysSinceFullWriting: 1 });
    expect(recent.find((i) => i.activity === "PARAGRAPH")?.minutes).toBe(25);
    expect(recent.some((i) => i.activity === "WRITING")).toBe(false);
    for (const days of [2, null]) {
      const plan = buildDailyPlan({ ...base, paragraphLabAvailable: true, daysSinceFullWriting: days });
      expect(plan.some((i) => i.activity === "WRITING")).toBe(true);
    }
  });

  it("never exceeds the budget with every Phase 3 activity present", () => {
    for (const budget of [30, 45, 60, 90, 120, 180]) {
      const plan = buildDailyPlan({
        ...base,
        budgetMinutes: budget,
        collocationCards: { due: 5, newAvailable: 5 },
        sentenceGymAvailable: true,
        sentenceEvidence: { evidenceCount: 8, recentMean: 0.8 },
        paragraphLabAvailable: true,
        daysSinceFullWriting: 0,
      });
      expect(planTotal(plan)).toBeLessThanOrEqual(budget);
      expect(plan.every((i) => i.reason && i.reasonUz)).toBe(true);
    }
  });
});
