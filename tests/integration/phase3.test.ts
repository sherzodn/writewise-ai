import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { newStudent, testDb } from "./helpers";
import { FakeProvider } from "@/server/ai/fake";
import { ServiceError } from "@/server/services/types";
import { AI_POLICY, buildEvaluationRequest, evaluateSubmission, patternCatalogue } from "@/server/services/examiner";
import { nextOpenTask, planBlockProgress, submitOpenAttempt } from "@/server/services/open-production";
import {
  completeCollocationPlanItem,
  COLLOCATION_SRS_POLICY,
  countCollocations,
  getCollocationQueue,
  revealCollocation,
  submitCollocationReview,
} from "@/server/services/collocations";
import { submitPracticeWriting } from "@/server/services/writing";
import { getOrCreateTodayPlan } from "@/server/services/plan";
import { localDay } from "@/domain/dates";

const db = testDb();
afterAll(() => db.$disconnect());
afterEach(() => vi.unstubAllEnvs());

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof ServiceError ? e.code : String(e);
  }
};

const GOOD = "Plastic waste in the ocean poses a serious threat to marine wildlife such as turtles.";
const FLAWED = "Plastic waste poses a serious threat to sea animals, and informations about it is limited.";

describe("Sentence Gym / Paragraph Lab marking", () => {
  it("marks an answer, stores it with a server-computed score and feeds the skill profile", async () => {
    const student = await newStudent();
    const provider = new FakeProvider();
    const res = await submitOpenAttempt(db, student, { taskId: "og-col-pose-threat", response: GOOD }, { provider });
    expect(res).toMatchObject({ verdict: "MEETS", score: 1, errors: [] });
    expect(res.modelAnswers.length).toBeGreaterThan(0); // revealed only after the attempt
    expect(provider.calls).toBe(1);

    const attempt = await db.openTaskAttempt.findUniqueOrThrow({ where: { id: res.attemptId } });
    expect(attempt).toMatchObject({ studentId: student.id, promptVersionId: "open-production-v1", provider: "fake", score: 1 });
    const skill = await db.studentSkill.findFirstOrThrow({ where: { studentId: student.id, skill: { code: "collocation.academic" } } });
    expect(skill.evidenceCount).toBe(1);
    const log = await db.aIUsageLog.findFirstOrThrow({ where: { studentId: student.id, feature: "OPEN_PRODUCTION" } });
    expect(log).toMatchObject({ status: "SUCCESS", attempt: 1 });
  });

  it("verified errors become Mistake Bank occurrences linked to the attempt", async () => {
    const student = await newStudent();
    const res = await submitOpenAttempt(db, student, { taskId: "og-col-pose-threat", response: FLAWED }, { provider: new FakeProvider() });
    expect(res.verdict).toBe("PARTLY"); // accuracy NOT_MET: (2 + 0 + 1) / 5 = 0.6
    expect(res.score).toBe(0.6);
    expect(res.errors).toHaveLength(1);
    const occ = await db.mistakeOccurrence.findFirstOrThrow({ where: { openTaskAttemptId: res.attemptId }, include: { mistake: true } });
    expect(occ).toMatchObject({ originalText: "informations", correctedText: "information" });
    expect(occ.mistake).toMatchObject({ studentId: student.id, patternKey: "writing.grammar.general" });
  });

  it("rejects answers that fail the deterministic pre-check without calling the AI or storing anything", async () => {
    const student = await newStudent();
    const provider = new FakeProvider();
    expect(await codeOf(submitOpenAttempt(db, student, { taskId: "og-col-pose-threat", response: "Plastic is a big danger to animals in the sea today." }, { provider }))).toBe("INVALID");
    expect(await codeOf(submitOpenAttempt(db, student, { taskId: "og-comb-contrast-01", response: "Electric cars are expensive to buy. They are cheap to run." }, { provider }))).toBe("INVALID");
    expect(provider.calls).toBe(0);
    expect(await db.openTaskAttempt.count({ where: { studentId: student.id } })).toBe(0);
    expect(await db.aIUsageLog.count({ where: { studentId: student.id } })).toBe(0);
  });

  it("retries malformed output once, and stores nothing when the model keeps failing or refuses", async () => {
    const student = await newStudent();
    const retry = new FakeProvider("invalid-once");
    const ok = await submitOpenAttempt(db, student, { taskId: "og-col-pose-threat", response: GOOD }, { provider: retry });
    expect(ok.verdict).toBe("MEETS");
    expect(retry.calls).toBe(2);
    const logs = await db.aIUsageLog.findMany({ where: { studentId: student.id }, orderBy: { attempt: "asc" } });
    expect(logs.map((l) => [l.attempt, l.status])).toEqual([
      [1, "INVALID_OUTPUT"],
      [2, "SUCCESS"],
    ]);

    for (const mode of ["invalid", "refuse", "down"] as const) {
      const before = await db.openTaskAttempt.count({ where: { studentId: student.id } });
      expect(await codeOf(submitOpenAttempt(db, student, { taskId: "og-col-pose-threat", response: GOOD }, { provider: new FakeProvider(mode) }))).toBe("UNAVAILABLE");
      expect(await db.openTaskAttempt.count({ where: { studentId: student.id } })).toBe(before);
    }
  });

  it("enforces the daily marking budget", async () => {
    const student = await newStudent();
    const day = localDay(new Date(), student.timezone);
    await db.aIUsageLog.createMany({
      data: Array.from({ length: AI_POLICY.openChecksPerDay }, () => ({
        studentId: student.id,
        feature: "OPEN_PRODUCTION" as const,
        provider: "fake",
        model: "fake",
        status: "SUCCESS" as const,
        localDay: day,
      })),
    });
    const provider = new FakeProvider();
    expect(await codeOf(submitOpenAttempt(db, student, { taskId: "og-col-pose-threat", response: GOOD }, { provider }))).toBe("LIMIT");
    expect(provider.calls).toBe(0);
  });

  it("never sends model answers before an attempt and moves on to a fresh task", async () => {
    const student = await newStudent();
    const first = await nextOpenTask(db, student, "gym");
    expect(first).not.toBeNull();
    expect(JSON.stringify(first)).not.toMatch(/modelAnswers|acceptableVariations|commonWeaknesses/);
    const task = await db.openTask.findUniqueOrThrow({ where: { id: first!.id } });
    for (const a of task.modelAnswers) expect(JSON.stringify(first)).not.toContain(a);

    await submitOpenAttempt(db, student, { taskId: first!.id, response: task.modelAnswers[0] }, { provider: new FakeProvider() });
    const second = await nextOpenTask(db, student, "gym");
    expect(second!.id).not.toBe(first!.id);

    const lab = await nextOpenTask(db, student, "lab");
    expect(lab!.kind).toBe("PARAGRAPH");
    const focused = await nextOpenTask(db, student, "gym", { phraseFunction: "hedging" });
    expect(focused!.id).toBe("og-ph-hedging-01");
  });

  it("links attempts to a plan block, completes it at its target, and refuses another student's plan item", async () => {
    vi.stubEnv("LLM_PROVIDER", "fake");
    const student = await newStudent();
    const ctx = { ...student, diagnosticCompletedAt: new Date() };
    // A recent full task → today's writing block is the Paragraph Lab.
    await submitPracticeWriting(db, ctx, { promptId: "wp-prac-t2-01", response: "word ".repeat(60).trim() });
    const plan = await getOrCreateTodayPlan(db, ctx);
    const lab = plan.items.find((i) => i.activity === "PARAGRAPH");
    expect(lab).toBeDefined();
    expect(plan.items.map((i) => i.activity)).toContain("COLLOCATION_SRS");

    const progress = await planBlockProgress(db, ctx, lab!.id);
    expect(progress).toMatchObject({ area: "lab", done: 0 });
    const tasks = await db.openTask.findMany({ where: { kind: "PARAGRAPH" }, orderBy: { id: "asc" } });

    const other = await newStudent();
    expect(await codeOf(submitOpenAttempt(db, other, { taskId: tasks[0].id, response: tasks[0].modelAnswers[0], planItemId: lab!.id }, { provider: new FakeProvider() }))).toBe("NOT_FOUND");
    // A gym task cannot be credited to the paragraph block.
    expect(await codeOf(submitOpenAttempt(db, ctx, { taskId: "og-col-pose-threat", response: GOOD, planItemId: lab!.id }, { provider: new FakeProvider() }))).toBe("INVALID");

    let done = false;
    for (const t of tasks.slice(0, progress!.target)) {
      const r = await submitOpenAttempt(db, ctx, { taskId: t.id, response: t.modelAnswers[0], planItemId: lab!.id }, { provider: new FakeProvider() });
      done = r.planItemDone;
    }
    expect(done).toBe(true);
    expect((await db.dailyPlanItem.findUniqueOrThrow({ where: { id: lab!.id } })).status).toBe("DONE");
  });
});

describe("collocation SRS", () => {
  it("introduces at most the daily cap of new cards and schedules reviews on the server", async () => {
    const student = await newStudent();
    const now = new Date();
    const queue = await getCollocationQueue(db, student, now);
    expect(queue).toHaveLength(COLLOCATION_SRS_POLICY.newCardsPerDay);
    expect(queue.every((c) => c.isNew && c.gappedExample.includes("_____"))).toBe(true);
    expect(JSON.stringify(queue)).not.toMatch(/acceptedAnswers|"phrase"/);

    const card = queue[0];
    const col = await db.collocation.findUniqueOrThrow({ where: { id: card.collocationId } });
    // A known wrong collocate only allows AGAIN.
    const wrong = await revealCollocation(db, { collocationId: col.id, response: col.wrongAlternatives[0] });
    expect(wrong.allowedQualities).toEqual(["AGAIN"]);
    expect(await codeOf(submitCollocationReview(db, student, { collocationId: col.id, response: col.wrongAlternatives[0], quality: "GOOD" }, now))).toBe("INVALID");

    const r = await submitCollocationReview(db, student, { collocationId: col.id, response: col.acceptedAnswers[0], quality: "GOOD" }, now);
    expect(r.intervalDays).toBe(1);
    expect(await codeOf(submitCollocationReview(db, student, { collocationId: col.id, response: col.acceptedAnswers[0], quality: "GOOD" }, now))).toBe("CONFLICT");
    const skill = await db.studentSkill.findFirstOrThrow({ where: { studentId: student.id, skill: { code: "collocation.academic" } } });
    expect(skill.evidenceCount).toBe(1);

    const counts = await countCollocations(db, student.id, now);
    expect(counts.learned).toBe(1);
  });

  it("completes the plan item only when the queue is empty", async () => {
    const student = await newStudent();
    const ctx = { ...student, diagnosticCompletedAt: new Date() };
    const plan = await getOrCreateTodayPlan(db, ctx);
    const item = plan.items.find((i) => i.activity === "COLLOCATION_SRS")!;
    expect(await codeOf(completeCollocationPlanItem(db, ctx, item.id))).toBe("INVALID");
    for (const c of await getCollocationQueue(db, ctx)) {
      const col = await db.collocation.findUniqueOrThrow({ where: { id: c.collocationId } });
      await submitCollocationReview(db, ctx, { collocationId: col.id, response: col.acceptedAnswers[0], quality: "GOOD" });
    }
    await completeCollocationPlanItem(db, ctx, item.id);
    expect((await db.dailyPlanItem.findUniqueOrThrow({ where: { id: item.id } })).status).toBe("DONE");
    const other = await newStudent();
    expect(await codeOf(completeCollocationPlanItem(db, other, item.id))).toBe("NOT_FOUND");
  });
});

describe("Task 1 with data-defined visuals", () => {
  const T1 =
    "The line graph shows how many commuter trips were made by car, bus and bicycle in Greenford between 2000 and 2020. " +
    "Overall, car use fell after a peak in 2008, while bus and bicycle trips became more popular. " +
    "Car trips rose from 120,000 to 142,000 in 2008 before falling to 110,000 in 2020. " +
    "Cycling grew steadily from 8,000 to 45,000 trips a day over the period.";

  it("snapshots the visual, sends the same data to the examiner and scores Task Achievement", async () => {
    const student = await newStudent();
    const sub = await submitPracticeWriting(db, student, { promptId: "wp-t1-line-01", response: T1 });
    expect(sub.taskType).toBe("TASK1");
    expect(sub.visualSnapshot).toMatchObject({ kind: "line", categories: ["2000", "2004", "2008", "2012", "2016", "2020"] });

    const prompt = await db.writingPrompt.findUniqueOrThrow({ where: { id: "wp-t1-line-01" } });
    const request = buildEvaluationRequest(sub, prompt, await patternCatalogue(db));
    expect(request).toContain("<visual_data>");
    expect(request).toContain("| 2008 | 142 | 55 | 15 |");
    expect(request).toContain("Car: 120 thousand trips in 2000 → 110 thousand trips in 2020");

    const ev = await evaluateSubmission(db, student, sub.id, { provider: new FakeProvider() });
    expect(Number(ev.taskBand)).toBe(6);
    const ta = await db.studentSkill.findFirstOrThrow({ where: { studentId: student.id, skill: { code: "ielts.task_achievement" } } });
    expect(ta.evidenceCount).toBe(1);
    const tr = await db.studentSkill.findFirst({ where: { studentId: student.id, skill: { code: "ielts.task_response" } } });
    expect(tr).toBeNull();
  });
});
