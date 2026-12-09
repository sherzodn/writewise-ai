import { afterAll, describe, expect, it } from "vitest";
import { newStudent, responseFor, testDb } from "./helpers";
import { FakeProvider } from "@/server/ai/fake";
import { ServiceError, type StudentCtx } from "@/server/services/types";
import { addDays, localDay } from "@/domain/dates";
import { completeDiagnostic, startOrResumeDiagnostic } from "@/server/services/diagnostic";
import { getSessionView, submitAnswer } from "@/server/services/practice";
import { getProgramme } from "@/server/services/programme";
import { getOrCreateTodayPlan } from "@/server/services/plan";
import { checkpointComparison, startOrResumeCheckpoint } from "@/server/services/checkpoints";
import { getMockExamView, MOCK_POLICY, startMockExam, submitMockExam } from "@/server/services/mock-exam";
import { evaluateSubmission } from "@/server/services/examiner";
import { pickPracticePrompt } from "@/server/services/writing";
import { getProgressSeries, getWeeklyReport } from "@/server/services/reports";
import { dismissLanguageSuggestion, languageSuggestion, setLanguageMode } from "@/server/services/profile";

const db = testDb();
afterAll(() => db.$disconnect());

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof ServiceError ? e.code : String(e);
  }
};

const ESSAY = Array(60).fill("Free public transport could reduce congestion in large cities.").join(" ");
const T1 =
  "The line graph shows how people in Greenford travelled to work between 2010 and 2020. Overall, car use fell while cycling rose steadily over the period. " +
  "In 2010 most commuters drove, but by 2020 the figure had dropped considerably.";
const T2 =
  "Many people believes that public libraries deserve more government money than museums. In my opinion, both are valuable, but libraries should come first. " +
  "Firstly, libraries give free access to books and the internet for families who cannot afford them. Secondly, museums can charge visitors without excluding many people.";

/** A student whose diagnostic was finished `daysAgo` days ago (programme day = daysAgo + 1). */
async function studentOnDay(day: number, correct = (i: number) => i % 2 === 0): Promise<StudentCtx> {
  const student = await newStudent();
  const a = await startOrResumeDiagnostic(db, student);
  const session = await db.studySession.findUniqueOrThrow({ where: { id: a.studySessionId } });
  for (const [i, id] of session.exerciseIds.entries()) {
    await submitAnswer(db, student, { sessionId: session.id, exerciseId: id, response: await responseFor(id, correct(i)) });
  }
  const startedAt = addDays(new Date(), -(day - 1));
  await completeDiagnostic(db, student, { assessmentId: a.id, writing: ESSAY }, startedAt);
  return { ...student, diagnosticCompletedAt: startedAt };
}

async function answerAll(student: StudentCtx, sessionId: string, correct: (i: number) => boolean) {
  const session = await db.studySession.findUniqueOrThrow({ where: { id: sessionId } });
  for (const [i, id] of session.exerciseIds.entries()) {
    await submitAnswer(db, student, { sessionId, exerciseId: id, response: await responseFor(id, correct(i)) });
  }
}

describe("90-day programme", () => {
  it("starts on the diagnostic day and knows the week, focus and checkpoint", async () => {
    const fresh = await newStudent();
    expect(await getProgramme(db, fresh)).toBeNull();

    const s = await studentOnDay(30);
    const p = (await getProgramme(db, s))!;
    expect(p).toMatchObject({ day: 30, week: 5, phase: "SENTENCE_PARAGRAPH", checkpointDue: 1, completedCheckpoints: [] });
    expect(p.weekDef.title).toMatch(/Checkpoint 1/);
    expect(p.window.startDay <= p.today && p.today <= p.window.endDay).toBe(true);
  });

  it("plans the checkpoint retest and the mock exam on checkpoint day, within the budget", async () => {
    const s = await studentOnDay(30);
    const plan = await getOrCreateTodayPlan(db, s);
    expect(plan.items.map((i) => [i.activity, i.minutes])).toEqual([
      ["CHECKPOINT", 30],
      ["MOCK_EXAM", 60],
    ]);
    expect(plan.policyVersion).toMatch(/^plan-v3/);
  });

  it("practice prompts follow the week's preference and never use mock-only prompts", async () => {
    const s = await newStudent();
    for (let i = 0; i < 12; i++) {
      const p = await pickPracticePrompt(db, s.id);
      expect(p.mockOnly).toBe(false);
      await db.writingSubmission.create({
        data: { studentId: s.id, promptId: p.id, promptSnapshot: p.prompt, taskType: p.taskType, context: "PRACTICE", response: "x", wordCount: 1 },
      });
    }
    const week8 = await pickPracticePrompt(db, (await newStudent()).id, undefined, { taskType: "TASK1", questionTypes: ["process", "map"] });
    expect(week8.questionType).toBe("process");
  });
});

describe("checkpoints", () => {
  it("refuses before day 30; retests the diagnostic items with answers withheld; compares with the diagnostic", async () => {
    const early = await studentOnDay(12);
    expect(await codeOf(startOrResumeCheckpoint(db, early))).toBe("CONFLICT");

    const s = await studentOnDay(31, () => false);
    const cp = await startOrResumeCheckpoint(db, s);
    expect(cp.number).toBe(1);
    expect((await startOrResumeCheckpoint(db, s)).id).toBe(cp.id); // resumed, not duplicated

    const session = await db.studySession.findUniqueOrThrow({ where: { id: cp.studySessionId } });
    const diagItems = await db.exercise.count({ where: { isDiagnostic: true } });
    expect(session).toMatchObject({ kind: "CHECKPOINT" });
    expect(session.exerciseIds).toHaveLength(diagItems);

    const first = session.exerciseIds[0];
    const r = await submitAnswer(db, s, { sessionId: session.id, exerciseId: first, response: await responseFor(first, true) });
    expect(r.feedback).toBeNull();
    expect(JSON.stringify(await getSessionView(db, s, session.id))).not.toMatch(/correctIndex|accepted/);

    await answerAll(s, session.id, () => true);
    const done = await db.checkpoint.findUniqueOrThrow({ where: { id: cp.id } });
    expect(done.completedAt).not.toBeNull();
    const view = await getSessionView(db, s, session.id);
    expect(view.items.every((i) => i.feedback !== null)).toBe(true); // revealed after the retest

    const columns = await checkpointComparison(db, s);
    expect(columns.map((c) => c.label)).toEqual(["Diagnostic", "Checkpoint 1 (day 30)"]);
    const total = (c: (typeof columns)[number]) => c.skills.reduce((a, x) => a + x.correct, 0);
    expect(total(columns[0])).toBe(0);
    expect(total(columns[1])).toBe(diagItems);

    const p = (await getProgramme(db, s))!;
    expect(p).toMatchObject({ checkpointDue: null, checkpointAwaitingMock: 1, completedCheckpoints: [1] });
  });
});

describe("mock exam", () => {
  it("runs one 60-minute window with a Task 1 visual and a full Task 2, then evaluates both", async () => {
    const s = await studentOnDay(31);
    const cp = await startOrResumeCheckpoint(db, s);
    await answerAll(s, cp.studySessionId, () => true);

    const now = new Date();
    const mock = await startMockExam(db, s, {}, now);
    expect((await startMockExam(db, s, {}, now)).id).toBe(mock.id);
    expect(mock.deadlineAt.getTime() - mock.startedAt.getTime()).toBe(MOCK_POLICY.minutes * 60_000);
    expect((await db.checkpoint.findUniqueOrThrow({ where: { id: cp.id } })).mockExamId).toBe(mock.id);

    const view = await getMockExamView(db, s, mock.id);
    expect(view.task1.prompt).toMatchObject({ taskType: "TASK1" });
    expect(view.task1.prompt.visual).not.toBeNull();
    expect(view.task2.prompt).toMatchObject({ taskType: "TASK2", minWords: 250 });
    expect((await db.writingPrompt.findUniqueOrThrow({ where: { id: view.task2.prompt.id } })).mockOnly).toBe(true);

    expect(await codeOf(submitMockExam(db, s, { mockId: mock.id, task1: "Too short.", task2: T2 }, now))).toBe("INVALID");
    const other = await newStudent();
    expect(await codeOf(submitMockExam(db, other, { mockId: mock.id, task1: T1, task2: T2 }, now))).toBe("NOT_FOUND");
    expect(await codeOf(getMockExamView(db, other, mock.id))).toBe("NOT_FOUND");

    const res = await submitMockExam(db, s, { mockId: mock.id, task1: T1, task2: T2, task1Sec: 1100, task2Sec: 2300 }, new Date(now.getTime() + 50 * 60_000));
    expect(res.overtimeSec).toBe(0);
    expect(await codeOf(submitMockExam(db, s, { mockId: mock.id, task1: T1, task2: T2 }, now))).toBe("CONFLICT");
    const subs = await db.writingSubmission.findMany({ where: { id: { in: [res.task1SubmissionId, res.task2SubmissionId] } } });
    expect(subs.map((x) => [x.context, x.taskType]).sort()).toEqual([
      ["MOCK", "TASK1"],
      ["MOCK", "TASK2"],
    ]);
    expect(subs.find((x) => x.taskType === "TASK1")!.visualSnapshot).not.toBeNull();

    const provider = new FakeProvider();
    await evaluateSubmission(db, s, res.task1SubmissionId, { provider });
    await evaluateSubmission(db, s, res.task2SubmissionId, { provider });
    const after = await getMockExamView(db, s, mock.id);
    expect(after.estimatedBand).toBe(6); // fake bands: 6 and 6

    expect((await getProgramme(db, s))!.checkpointAwaitingMock).toBeNull();
    const cols = await checkpointComparison(db, s);
    expect(cols[1].writingBand).toBe(6);
  });

  it("accepts a short answer when time is up and records overtime", async () => {
    const s = await newStudent();
    const start = new Date(Date.now() - 2 * 3_600_000);
    const mock = await startMockExam(db, s, {}, start);
    const late = new Date(start.getTime() + 63 * 60_000);
    const res = await submitMockExam(db, s, { mockId: mock.id, task1: "Cars fell.", task2: "I agree with this view." }, late);
    expect(res.overtimeSec).toBe(180);
    expect(await codeOf(submitMockExam(db, s, { mockId: mock.id, task1: "", task2: "x" }, late))).toBe("CONFLICT");
  });

  it("marks the mock plan item done", async () => {
    const s = await studentOnDay(30);
    const plan = await getOrCreateTodayPlan(db, s);
    const item = plan.items.find((i) => i.activity === "MOCK_EXAM")!;
    const mock = await startMockExam(db, s, { planItemId: item.id });
    await submitMockExam(db, s, { mockId: mock.id, task1: T1, task2: T2 });
    expect((await db.dailyPlanItem.findUniqueOrThrow({ where: { id: item.id } })).status).toBe("DONE");
    const other = await newStudent();
    expect(await codeOf(startMockExam(db, other, { planItemId: item.id }))).toBe("NOT_FOUND");
  });
});

describe("weekly reports and progress series", () => {
  it("snapshots a finished week, reports the current week live and refuses future weeks", async () => {
    const s = await studentOnDay(10);
    const w1 = await getWeeklyReport(db, s, 1);
    expect(w1.live).toBe(false);
    // The diagnostic answers were given today (week 2 in this simulated timeline), so week 1 is empty.
    expect(w1.data.closed.attempts).toBe(0);
    expect(w1.data.recommendations.length).toBeGreaterThan(0);
    expect(await db.weeklyReport.count({ where: { studentId: s.id, weekNumber: 1 } })).toBe(1);
    // The snapshot is reused even if new evidence appears later.
    await db.weeklyReport.update({ where: { studentId_weekNumber: { studentId: s.id, weekNumber: 1 } }, data: { data: JSON.parse(JSON.stringify({ ...w1.data, activeDays: 99 })) } });
    expect((await getWeeklyReport(db, s, 1)).data.activeDays).toBe(99);

    const w2 = await getWeeklyReport(db, s, 2);
    expect(w2.live).toBe(true);
    expect(w2.data.daysElapsed).toBe(3);
    expect(w2.data.closed.attempts).toBe(await db.exerciseAttempt.count({ where: { studentId: s.id } }));
    expect(await codeOf(getWeeklyReport(db, s, 3))).toBe("NOT_FOUND");
    expect(await codeOf(getWeeklyReport(db, await newStudent(), 1))).toBe("NOT_FOUND");
  });

  it("builds chart series only from the student's own evidence", async () => {
    const s = await studentOnDay(3);
    const series = await getProgressSeries(db, s);
    expect(series.weeks).toHaveLength(1);
    expect(series.weeks[0].closedAttempts).toBe(await db.exerciseAttempt.count({ where: { studentId: s.id } }));
    expect(series.evaluations).toEqual([]);
    const articles = series.skills.find((x) => x.code === "grammar.articles")!;
    expect(articles.evidenceCount).toBeGreaterThan(0);
    expect(series.skills.find((x) => x.code === "ielts.task_response")).toMatchObject({ current: null, state: "NOT_ASSESSED" });
  });
});

describe("language-mode suggestion", () => {
  it("suggests English-dominant after strong recent practice, records switches and respects 'Not now'", async () => {
    const s = await studentOnDay(20, () => true); // 30 diagnostic answers, all correct
    // More correct closed practice in the last two weeks (diagnostic + a retest-sized batch).
    const extra = await db.studySession.create({
      data: { studentId: s.id, kind: "PRACTICE", exerciseIds: (await db.exercise.findMany({ where: { isDiagnostic: true }, select: { id: true } })).map((e) => e.id) },
    });
    await answerAll(s, extra.id, () => true);
    await db.studentProfile.update({ where: { id: s.id }, data: { createdAt: addDays(new Date(), -30) } });

    const suggestion = await languageSuggestion(db, s);
    expect(suggestion).toMatchObject({ mode: "ENGLISH_DOMINANT", direction: "more_english" });

    await dismissLanguageSuggestion(db, s.id);
    expect(await languageSuggestion(db, s)).toBeNull();

    await setLanguageMode(db, s.id, "ENGLISH_DOMINANT");
    const profile = await db.studentProfile.findUniqueOrThrow({ where: { id: s.id } });
    expect(profile.languageMode).toBe("ENGLISH_DOMINANT");
    expect(localDay(profile.languageModeChangedAt!, s.timezone)).toBe(localDay(new Date(), s.timezone));
  });
});
