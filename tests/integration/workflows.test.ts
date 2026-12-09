import { afterAll, describe, expect, it } from "vitest";
import { newStudent, responseFor, testDb } from "./helpers";
import { completeDiagnostic, startOrResumeDiagnostic } from "@/server/services/diagnostic";
import { getSessionView, startPracticeSession, submitAnswer } from "@/server/services/practice";
import { getOrCreateTodayPlan } from "@/server/services/plan";
import { getReviewQueue, submitReview } from "@/server/services/vocabulary";
import { submitPracticeWriting } from "@/server/services/writing";
import { attemptLogin, createSession, findStudentBySessionToken, LOGIN_POLICY } from "@/server/auth/session-store";
import { ServiceError } from "@/server/services/types";
import { DAY_MS } from "@/domain/dates";

const db = testDb();
afterAll(() => db.$disconnect());

const ESSAY = Array(60).fill("Free public transport could reduce congestion in large cities.").join(" ");

async function finishDiagnostic(student: Awaited<ReturnType<typeof newStudent>>, correctFn: (i: number) => boolean) {
  const a = await startOrResumeDiagnostic(db, student);
  const session = await db.studySession.findUniqueOrThrow({ where: { id: a.studySessionId } });
  for (const [i, id] of session.exerciseIds.entries()) {
    await submitAnswer(db, student, { sessionId: session.id, exerciseId: id, response: await responseFor(id, correctFn(i)) });
  }
  const summary = await completeDiagnostic(db, student, { assessmentId: a.id, writing: ESSAY, timeSpentSec: 1800 });
  return { assessment: a, session, summary };
}

describe("diagnostic", () => {
  it("persists every attempt, sets provisional skill states, keeps IELTS criteria unassessed, stores writing", async () => {
    const student = await newStudent();
    const { session, summary } = await finishDiagnostic(student, (i) => i % 2 === 0);

    const attempts = await db.exerciseAttempt.count({ where: { studySessionId: session.id, studentId: student.id } });
    expect(attempts).toBe(session.exerciseIds.length);

    const states = await db.studentSkill.findMany({ where: { studentId: student.id }, include: { skill: true } });
    expect(states.length).toBeGreaterThan(0);
    for (const s of states) {
      expect(["BEGINNER", "DEVELOPING"]).toContain(s.masteryState); // provisional cap
      expect(s.evidenceCount).toBeLessThan(5);
    }
    expect(states.some((s) => s.skill.category === "IELTS_CRITERION")).toBe(false);

    const writing = await db.writingSubmission.findFirstOrThrow({ where: { studentId: student.id, context: "DIAGNOSTIC" } });
    expect(writing.response).toBe(ESSAY);
    expect(writing.promptSnapshot).toMatch(/public transport/);
    expect(writing.status).toBe("AWAITING_EVALUATION");
    expect(summary.skills.every((s) => s.provisional)).toBe(true);

    const profile = await db.studentProfile.findUniqueOrThrow({ where: { id: student.id } });
    expect(profile.diagnosticCompletedAt).not.toBeNull();
    const mistakes = await db.mistake.count({ where: { studentId: student.id } });
    expect(mistakes).toBeGreaterThan(0);
  });

  it("never sends answer keys or correctness to the client during the diagnostic", async () => {
    const student = await newStudent();
    const a = await startOrResumeDiagnostic(db, student);
    const view = await getSessionView(db, student, a.studySessionId);
    const json = JSON.stringify(view);
    expect(json).not.toMatch(/correctIndex|accepted|"answer"/);
    expect(view.items.every((i) => i.feedback === null && !i.answered)).toBe(true);
    const first = view.items[0].exercise.id;
    const r = await submitAnswer(db, student, { sessionId: a.studySessionId, exerciseId: first, response: await responseFor(first, false) });
    expect(r.feedback).toBeNull();
    const resumed = await getSessionView(db, student, a.studySessionId);
    expect(resumed.items[0]).toMatchObject({ answered: true, feedback: null });
  });

  it("refuses to finish with unanswered items, too-short writing, or twice", async () => {
    const student = await newStudent();
    const a = await startOrResumeDiagnostic(db, student);
    await expect(completeDiagnostic(db, student, { assessmentId: a.id, writing: ESSAY })).rejects.toThrow(/Answer every question/);
    const session = await db.studySession.findUniqueOrThrow({ where: { id: a.studySessionId } });
    for (const id of session.exerciseIds) {
      await submitAnswer(db, student, { sessionId: session.id, exerciseId: id, response: await responseFor(id, true) });
    }
    await expect(completeDiagnostic(db, student, { assessmentId: a.id, writing: "Too short." })).rejects.toThrow(/at least 50 words/);
    await completeDiagnostic(db, student, { assessmentId: a.id, writing: ESSAY });
    await expect(completeDiagnostic(db, student, { assessmentId: a.id, writing: ESSAY })).rejects.toThrow(/already completed/);
  });

  it("resumes the same open diagnostic instead of creating a new one", async () => {
    const student = await newStudent();
    const a = await startOrResumeDiagnostic(db, student);
    const b = await startOrResumeDiagnostic(db, student);
    expect(b.id).toBe(a.id);
  });
});

describe("practice and Mistake Bank", () => {
  it("records a wrong answer as a mistake, aggregates repeats, and is idempotent on double submit", async () => {
    const student = await newStudent();
    const s1 = await startPracticeSession(db, student, { target: { kind: "skill", skillCode: "grammar.articles" } });
    const view = await getSessionView(db, student, s1);
    const ex = view.items[0].exercise.id;

    const wrong = await responseFor(ex, false);
    const r1 = await submitAnswer(db, student, { sessionId: s1, exerciseId: ex, response: wrong });
    expect(r1.feedback!.isCorrect).toBe(false);
    expect(r1.feedback!.explanation.length).toBeGreaterThan(10);
    expect(r1.feedback!.explanationUz).not.toBeNull(); // BILINGUAL default

    const again = await submitAnswer(db, student, { sessionId: s1, exerciseId: ex, response: await responseFor(ex, true) });
    expect(again.feedback!.isCorrect).toBe(false); // first answer stands
    expect(await db.exerciseAttempt.count({ where: { studySessionId: s1 } })).toBe(1);

    const exercise = await db.exercise.findUniqueOrThrow({ where: { id: ex } });
    let mistake = await db.mistake.findUniqueOrThrow({
      where: { studentId_patternKey: { studentId: student.id, patternKey: exercise.patternKey } },
      include: { occurrences: true },
    });
    expect(mistake.occurrenceCount).toBe(1);
    expect(mistake.occurrences).toHaveLength(1);

    // Same pattern wrong in a later session → aggregated into the same pattern.
    const s2 = await startPracticeSession(db, student, { target: { kind: "pattern", patternKey: exercise.patternKey } });
    const v2 = await getSessionView(db, student, s2);
    const samePattern = await db.exercise.findMany({ where: { id: { in: v2.items.map((i) => i.exercise.id) }, patternKey: exercise.patternKey } });
    expect(samePattern.length).toBeGreaterThan(0);
    await submitAnswer(db, student, { sessionId: s2, exerciseId: samePattern[0].id, response: await responseFor(samePattern[0].id, false) });
    mistake = await db.mistake.findUniqueOrThrow({ where: { id: mistake.id }, include: { occurrences: true } });
    expect(mistake.occurrenceCount).toBe(2);
    expect(mistake.occurrences).toHaveLength(2);
    expect(await db.mistake.count({ where: { studentId: student.id, patternKey: exercise.patternKey } })).toBe(1);
  });

  it("completing a plan-linked session marks the plan item done", async () => {
    const student = await newStudent();
    await finishDiagnostic(student, () => false);
    const ctx = { ...student, diagnosticCompletedAt: new Date() };
    await db.dailyPlan.deleteMany({ where: { studentId: student.id } }); // force a post-diagnostic plan
    const plan = await getOrCreateTodayPlan(db, ctx);
    const grammar = plan.items.find((i) => i.activity === "GRAMMAR")!;
    const sessionId = await startPracticeSession(db, ctx, { target: { kind: "skill", skillCode: grammar.skill!.code }, planItemId: grammar.id });
    // Resuming returns the same open session.
    expect(await startPracticeSession(db, ctx, { target: { kind: "skill", skillCode: grammar.skill!.code }, planItemId: grammar.id })).toBe(sessionId);

    const view = await getSessionView(db, ctx, sessionId);
    let last;
    for (const item of view.items) {
      last = await submitAnswer(db, ctx, { sessionId, exerciseId: item.exercise.id, response: await responseFor(item.exercise.id, true) });
    }
    expect(last!.sessionCompleted).toBe(true);
    const updated = await db.dailyPlanItem.findUniqueOrThrow({ where: { id: grammar.id } });
    expect(updated.status).toBe("DONE");
  });

  it("hides Uzbek explanations in immersion mode", async () => {
    const student = await newStudent({ languageMode: "IMMERSION" });
    const s = await startPracticeSession(db, student, { target: { kind: "skill", skillCode: "grammar.passive_voice" } });
    const view = await getSessionView(db, student, s);
    expect(view.items.every((i) => i.exercise.instructionsUz === null)).toBe(true);
    const r = await submitAnswer(db, student, { sessionId: s, exerciseId: view.items[0].exercise.id, response: await responseFor(view.items[0].exercise.id, false) });
    expect(r.feedback!.explanationUz).toBeNull();
  });

  it("rejects exercises outside the session and vocabulary as a practice skill", async () => {
    const student = await newStudent();
    const s = await startPracticeSession(db, student, { target: { kind: "skill", skillCode: "grammar.articles" } });
    await expect(submitAnswer(db, student, { sessionId: s, exerciseId: "col-p01", response: { choiceIndex: 0 } })).rejects.toThrow(/not part of this session/);
    await expect(startPracticeSession(db, student, { target: { kind: "skill", skillCode: "vocabulary.active_recall" } })).rejects.toThrow(ServiceError);
  });
});

describe("student data isolation", () => {
  it("student B cannot read or write student A's sessions, plan items, or mistakes", async () => {
    const a = await newStudent();
    const b = await newStudent();
    const sessionA = await startPracticeSession(db, a, { target: { kind: "skill", skillCode: "grammar.articles" } });
    const viewA = await getSessionView(db, a, sessionA);
    const exId = viewA.items[0].exercise.id;
    await submitAnswer(db, a, { sessionId: sessionA, exerciseId: exId, response: await responseFor(exId, false) });

    await expect(getSessionView(db, b, sessionA)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(submitAnswer(db, b, { sessionId: sessionA, exerciseId: viewA.items[1].exercise.id, response: { choiceIndex: 0 } })).rejects.toMatchObject({ code: "NOT_FOUND" });

    const planA = await getOrCreateTodayPlan(db, a);
    await expect(
      startPracticeSession(db, b, { target: { kind: "skill", skillCode: "grammar.articles" }, planItemId: planA.items[0].id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(startOrResumeDiagnostic(db, b, planA.items[0].id)).rejects.toMatchObject({ code: "NOT_FOUND" });

    const ex = await db.exercise.findUniqueOrThrow({ where: { id: exId } });
    await expect(startPracticeSession(db, b, { target: { kind: "pattern", patternKey: ex.patternKey } })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      submitPracticeWriting(db, b, { promptId: "wp-prac-t2-01", response: ESSAY, planItemId: planA.items[0].id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await db.mistake.count({ where: { studentId: b.id } })).toBe(0);
  });
});

describe("vocabulary SRS", () => {
  it("AGAIN schedules tomorrow; GOOD after correct recall moves due date; disallowed ratings and early reviews are rejected", async () => {
    const student = await newStudent();
    const now = new Date("2026-12-09T06:00:00Z");
    const queue = await getReviewQueue(db, student, now);
    expect(queue).toHaveLength(8); // daily new-word cap
    expect(JSON.stringify(queue)).not.toMatch(/acceptedForms|headword/);

    const [first, second] = queue;
    await expect(submitReview(db, student, { itemId: first.itemId, response: "wrong", quality: "GOOD" }, now)).rejects.toThrow(/not available/);
    const r1 = await submitReview(db, student, { itemId: first.itemId, response: "", quality: "AGAIN" }, now);
    expect(Math.round((r1.dueAt.getTime() - now.getTime()) / DAY_MS)).toBe(1);

    const item2 = await db.vocabularyItem.findUniqueOrThrow({ where: { id: second.itemId } });
    const r2 = await submitReview(db, student, { itemId: second.itemId, response: item2.acceptedForms[0], quality: "GOOD" }, now);
    expect(r2.intervalDays).toBe(1);
    await expect(submitReview(db, student, { itemId: second.itemId, response: item2.acceptedForms[0], quality: "GOOD" }, now)).rejects.toThrow(/not due/);

    const later = new Date(now.getTime() + 1.1 * DAY_MS);
    const r3 = await submitReview(db, student, { itemId: second.itemId, response: item2.acceptedForms[0], quality: "GOOD" }, later);
    expect(r3.intervalDays).toBe(3);
    const reviews = await db.vocabularyReview.count({ where: { studentVocabulary: { studentId: student.id } } });
    expect(reviews).toBe(3);

    const skill = await db.studentSkill.findFirstOrThrow({ where: { studentId: student.id, skill: { code: "vocabulary.active_recall" } } });
    expect(skill.evidenceCount).toBe(3);
  });
});

describe("daily plan", () => {
  it("is generated once per day, within budget, with a reason for every item", async () => {
    const student = await newStudent();
    const p1 = await getOrCreateTodayPlan(db, student);
    const p2 = await getOrCreateTodayPlan(db, student);
    expect(p2.id).toBe(p1.id);
    expect(p1.items[0].activity).toBe("DIAGNOSTIC");
    expect(p1.totalMinutes).toBeLessThanOrEqual(90);
    expect(p1.items.every((i) => i.reason.length > 0 && i.reasonUz.length > 0)).toBe(true);
  });

  it("after the diagnostic, schedules practice from evidence and respects a custom budget", async () => {
    const student = await newStudent();
    await finishDiagnostic(student, (i) => i % 3 !== 0);
    const plan = await getOrCreateTodayPlan(db, { ...student, diagnosticCompletedAt: new Date(), dailyMinutes: 60 }, new Date(Date.now() + 2 * DAY_MS));
    const activities = plan.items.map((i) => i.activity);
    expect(activities).toContain("GRAMMAR");
    expect(activities).toContain("MISTAKE_REVIEW");
    expect(activities).not.toContain("DIAGNOSTIC");
    expect(plan.totalMinutes).toBeLessThanOrEqual(60);
    expect(plan.items.reduce((a, i) => a + i.minutes, 0)).toBe(plan.totalMinutes);
  });
});

describe("authentication", () => {
  it("logs in with the right password, rejects others generically, and rate-limits", async () => {
    const student = await newStudent();
    const user = await db.user.findFirstOrThrow({ where: { profile: { id: student.id } } });
    expect(await attemptLogin(db, user.email.toUpperCase(), "test-password-123")).toMatchObject({ ok: true });
    expect(await attemptLogin(db, "nobody@test.local", "x")).toEqual({ ok: false, reason: "invalid" });
    for (let i = 0; i < LOGIN_POLICY.maxFailures; i++) {
      expect(await attemptLogin(db, user.email, "wrong")).toEqual({ ok: false, reason: "invalid" });
    }
    expect(await attemptLogin(db, user.email, "test-password-123")).toEqual({ ok: false, reason: "rate_limited" });
  });

  it("stores only a token hash and rejects expired sessions", async () => {
    const student = await newStudent();
    const user = await db.user.findFirstOrThrow({ where: { profile: { id: student.id } } });
    const { token } = await createSession(db, user.id);
    expect(await db.session.count({ where: { tokenHash: token } })).toBe(0);
    expect((await findStudentBySessionToken(db, token))?.id).toBe(student.id);
    await db.session.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await findStudentBySessionToken(db, token)).toBeNull();
    expect(await findStudentBySessionToken(db, "forged-token")).toBeNull();
  });
});
