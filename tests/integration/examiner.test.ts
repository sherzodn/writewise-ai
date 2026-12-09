import { afterAll, describe, expect, it } from "vitest";
import { newStudent, testDb } from "./helpers";
import { submitPracticeWriting } from "@/server/services/writing";
import { AI_POLICY, aiUsageToday, evaluateSubmission, getEvaluationView, submitRevision, syncPromptVersions } from "@/server/services/examiner";
import { ServiceError } from "@/server/services/types";
import { FakeProvider } from "@/server/ai/fake";

const db = testDb();
afterAll(() => db.$disconnect());

const TEXT =
  "Many people believes that public transport should be free for everyone in large cities. " +
  "In my opinion, this policy would bring more benefits than drawbacks for ordinary citizens. " +
  "Firstly, free buses would reduce traffic congestion because commuters would leave their cars at home. " +
  "Secondly, low-income families would save money that they could spend on education and health.";

async function newSubmission(student: Awaited<ReturnType<typeof newStudent>>) {
  return submitPracticeWriting(db, student, { promptId: "wp-prac-t2-01", response: TEXT, timeSpentSec: 900 });
}

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof ServiceError ? e.code : String(e);
  }
};

describe("AI writing evaluation", () => {
  it("stores the evaluation, feeds Mistake Bank and IELTS criterion skills, marks the submission evaluated", async () => {
    const student = await newStudent();
    const sub = await newSubmission(student);
    const provider = new FakeProvider();

    const ev = await evaluateSubmission(db, student, sub.id, { provider });
    expect(Number(ev.overallBand)).toBe(6); // mean(6, 6, 6.5, 6) = 6.125 → 6.0
    expect(ev.promptVersionId).toBe("writing-examiner-v1");

    const view = await getEvaluationView(db, student.id, sub.id);
    expect(view.status).toBe("EVALUATED");
    expect(view.evaluation!.feedback).toHaveLength(2);
    const [err, style] = view.evaluation!.feedback;
    expect(err.isError).toBe(true);
    expect(err.patternKey).toBe("grammar.subject_verb_agreement.head_noun");
    expect(style.isError).toBe(false);
    expect(style.mistakeId).toBeNull(); // optional style is never a mistake

    const mistake = await db.mistake.findUniqueOrThrow({
      where: { studentId_patternKey: { studentId: student.id, patternKey: "grammar.subject_verb_agreement.head_noun" } },
      include: { occurrences: true },
    });
    expect(mistake.occurrences[0].writingSubmissionId).toBe(sub.id);
    expect(err.mistakeId).toBe(mistake.id);

    const criterionSkills = await db.studentSkill.findMany({
      where: { studentId: student.id, skill: { category: "IELTS_CRITERION" } },
      include: { skill: true },
    });
    expect(criterionSkills.map((s) => s.skill.code).sort()).toEqual([
      "ielts.coherence_cohesion",
      "ielts.grammatical_range_accuracy",
      "ielts.lexical_resource",
      "ielts.task_response",
    ]);
    for (const s of criterionSkills) {
      expect(s.evidenceCount).toBe(1);
      expect(["BEGINNER", "DEVELOPING"]).toContain(s.masteryState); // one essay never gives more than a provisional state
    }

    const logs = await db.aIUsageLog.findMany({ where: { studentId: student.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ status: "SUCCESS", feature: "WRITING_EVALUATION", attempt: 1, provider: "fake" });

    expect(await codeOf(evaluateSubmission(db, student, sub.id, { provider }))).toBe("CONFLICT");
  });

  it("retries once after malformed output and logs both calls", async () => {
    const student = await newStudent();
    const sub = await newSubmission(student);
    const provider = new FakeProvider("invalid-once");
    await evaluateSubmission(db, student, sub.id, { provider });
    expect(provider.calls).toBe(2);
    const logs = await db.aIUsageLog.findMany({ where: { studentId: student.id }, orderBy: { attempt: "asc" } });
    expect(logs.map((l) => [l.attempt, l.status])).toEqual([
      [1, "INVALID_OUTPUT"],
      [2, "SUCCESS"],
    ]);
    expect((await aiUsageToday(db, student)).evaluations).toBe(1); // a retry does not cost budget
  });

  it("returns a controlled error and releases the claim when output stays invalid", async () => {
    const student = await newStudent();
    const sub = await newSubmission(student);
    const provider = new FakeProvider("invalid");
    expect(await codeOf(evaluateSubmission(db, student, sub.id, { provider }))).toBe("UNAVAILABLE");
    expect(provider.calls).toBe(AI_POLICY.maxAttempts);
    const after = await db.writingSubmission.findUniqueOrThrow({ where: { id: sub.id } });
    expect(after.status).toBe("AWAITING_EVALUATION");
    expect(await db.writingEvaluation.count({ where: { submissionId: sub.id } })).toBe(0);
    expect(await db.mistake.count({ where: { studentId: student.id } })).toBe(0); // nothing fabricated
  });

  it("does not retry a refusal or an outage", async () => {
    const student = await newStudent();
    const sub = await newSubmission(student);
    for (const mode of ["refuse", "down"] as const) {
      const provider = new FakeProvider(mode);
      expect(await codeOf(evaluateSubmission(db, student, sub.id, { provider }))).toBe("UNAVAILABLE");
      expect(provider.calls).toBe(1);
    }
    const statuses = (await db.aIUsageLog.findMany({ where: { studentId: student.id }, orderBy: { createdAt: "asc" } })).map((l) => l.status);
    expect(statuses).toEqual(["REFUSED", "ERROR"]);
  });

  it("enforces the daily evaluation budget", async () => {
    const student = await newStudent();
    const now = new Date();
    await db.aIUsageLog.createMany({
      data: Array.from({ length: AI_POLICY.evaluationsPerDay }, () => ({
        studentId: student.id,
        feature: "WRITING_EVALUATION" as const,
        provider: "fake",
        model: "fake",
        attempt: 1,
        status: "SUCCESS" as const,
        localDay: new Intl.DateTimeFormat("en-CA", { timeZone: student.timezone }).format(now),
      })),
    });
    const sub = await newSubmission(student);
    const provider = new FakeProvider();
    expect(await codeOf(evaluateSubmission(db, student, sub.id, { provider, now }))).toBe("LIMIT");
    expect(provider.calls).toBe(0);
  });

  it("refuses to evaluate another student's submission or one already being evaluated", async () => {
    const owner = await newStudent();
    const other = await newStudent();
    const sub = await newSubmission(owner);
    const provider = new FakeProvider();
    expect(await codeOf(evaluateSubmission(db, other, sub.id, { provider }))).toBe("NOT_FOUND");
    expect(await codeOf(getEvaluationView(db, other.id, sub.id))).toBe("NOT_FOUND");

    await db.writingSubmission.update({ where: { id: sub.id }, data: { status: "EVALUATING", evaluationStartedAt: new Date() } });
    expect(await codeOf(evaluateSubmission(db, owner, sub.id, { provider }))).toBe("CONFLICT");
    // A stale claim (server died mid-call) can be taken over.
    await db.writingSubmission.update({ where: { id: sub.id }, data: { evaluationStartedAt: new Date(Date.now() - AI_POLICY.staleClaimMs - 1000) } });
    await evaluateSubmission(db, owner, sub.id, { provider });
    expect(provider.calls).toBe(1);
  });

  it("evaluates concurrent requests for the same text only once", async () => {
    const student = await newStudent();
    const sub = await newSubmission(student);
    const provider = new FakeProvider();
    const results = await Promise.allSettled([
      evaluateSubmission(db, student, sub.id, { provider }),
      evaluateSubmission(db, student, sub.id, { provider }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.writingEvaluation.count({ where: { submissionId: sub.id } })).toBe(1);
  });
});

describe("revision workflow", () => {
  it("checks the student's own rewrite; the first fix counts toward resolving the pattern", async () => {
    const student = await newStudent();
    const sub = await newSubmission(student);
    const provider = new FakeProvider();
    await evaluateSubmission(db, student, sub.id, { provider });
    const view = await getEvaluationView(db, student.id, sub.id);
    const item = view.evaluation!.feedback.find((f) => f.isError)!;
    const pattern = { studentId_patternKey: { studentId: student.id, patternKey: item.patternKey! } };

    const same = await submitRevision(db, student, { feedbackId: item.id, revisedText: item.original }, { provider });
    expect(same.verdict).toBe("NOT_FIXED");
    expect((await db.mistake.findUniqueOrThrow({ where: pattern })).correctStreak).toBe(0);

    const fixed = await submitRevision(db, student, { feedbackId: item.id, revisedText: "Many people believe that public transport should be free." }, { provider });
    expect(fixed.verdict).toBe("FIXED");
    expect((await db.mistake.findUniqueOrThrow({ where: pattern })).correctStreak).toBe(1);

    // Re-submitting fixes for the same item cannot farm progress.
    await submitRevision(db, student, { feedbackId: item.id, revisedText: "Most people believe public transport should be free." }, { provider });
    expect((await db.mistake.findUniqueOrThrow({ where: pattern })).correctStreak).toBe(1);

    expect(await db.writingRevision.count({ where: { feedbackId: item.id, studentId: student.id } })).toBe(3);
    expect(await db.aIUsageLog.count({ where: { studentId: student.id, feature: "REVISION_CHECK" } })).toBe(3);
  });

  it("rejects another student's feedback item and empty revisions", async () => {
    const owner = await newStudent();
    const other = await newStudent();
    const sub = await newSubmission(owner);
    const provider = new FakeProvider();
    await evaluateSubmission(db, owner, sub.id, { provider });
    const item = (await getEvaluationView(db, owner.id, sub.id)).evaluation!.feedback[0];
    expect(await codeOf(submitRevision(db, other, { feedbackId: item.id, revisedText: "Something new here." }, { provider }))).toBe("NOT_FOUND");
    expect(await codeOf(submitRevision(db, owner, { feedbackId: item.id, revisedText: "  " }, { provider }))).toBe("INVALID");
  });
});

describe("prompt versions", () => {
  it("refuses to silently change the text behind a published prompt id", async () => {
    const row = await db.promptVersion.findUniqueOrThrow({ where: { id: "writing-examiner-v1" } });
    await db.promptVersion.update({ where: { id: row.id }, data: { contentHash: "tampered" } });
    try {
      await expect(syncPromptVersions(db)).rejects.toThrow(/without a version bump/);
    } finally {
      await db.promptVersion.update({ where: { id: row.id }, data: { contentHash: row.contentHash } });
    }
    await expect(syncPromptVersions(db)).resolves.toBeUndefined();
  });
});
