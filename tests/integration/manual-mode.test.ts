import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { newStudent, testDb } from "./helpers";
import { FakeProvider } from "@/server/ai/fake";
import { PastedReplyProvider } from "@/server/ai";
import { WireOpenSchema } from "@/domain/open-production";
import { WireEvaluationSchema, WireRevisionSchema } from "@/domain/writing-evaluation";
import { ServiceError } from "@/server/services/types";
import { AI_POLICY, evaluateSubmission, evaluationManualPrompt, getEvaluationView, revisionManualPrompt, submitRevision } from "@/server/services/examiner";
import { openAvailability, openManualPrompt, submitOpenAttempt } from "@/server/services/open-production";
import { submitPracticeWriting } from "@/server/services/writing";
import { localDay } from "@/domain/dates";
import { OPEN_TASKS } from "@/content/open-tasks";
import type { z } from "zod";

const db = testDb();
afterAll(() => db.$disconnect());
afterEach(() => vi.unstubAllEnvs());

const errorOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof ServiceError ? e : null;
  }
};

/** Simulates the student's Claude chat: the fake model answers the pasted prompt, wrapped like a chat reply. */
async function chatReply(prompt: string, schema: z.ZodType) {
  // The fake model reads the request block (between the separators), as a real model would read the whole prompt.
  const request = prompt.split("\n=====\n")[1];
  const res = await new FakeProvider().generateJson({ system: "", user: request, schema, maxTokens: 1 });
  return "Here is the evaluation:\n```json\n" + JSON.stringify(res.json) + "\n```";
}

const GOOD = "Plastic waste in the ocean poses a serious threat to marine wildlife such as turtles.";
const ESSAY =
  "Many people believes that public transport should be free for everyone in large cities. " +
  "In my opinion, this policy would bring more benefits than drawbacks for ordinary citizens. " +
  "Firstly, free buses would reduce traffic congestion because commuters would leave their cars at home. " +
  "Secondly, low-income families would save money that they could spend on education and health.";

describe("manual (copy-and-paste) AI mode", () => {
  it("is the default when no API key is set, and can be turned off", async () => {
    vi.stubEnv("LLM_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "");
    expect(await openAvailability(db)).toEqual({ gym: true, lab: true });
    vi.stubEnv("AI_MANUAL_MODE", "off");
    expect(await openAvailability(db)).toEqual({ gym: false, lab: false });
  });

  it("open answers: pre-check first, no model answer in the prompt, pasted reply validated and stored as manual", async () => {
    const student = await newStudent();
    expect((await errorOf(openManualPrompt(db, student, { taskId: "og-col-pose-threat", response: "Too short." })))?.code).toBe("INVALID");

    const prompt = await openManualPrompt(db, student, { taskId: "og-col-pose-threat", response: GOOD });
    const task = OPEN_TASKS.find((t) => t.id === "og-col-pose-threat")!;
    for (const answer of task.modelAnswers) expect(prompt).not.toContain(answer);
    expect(prompt).toContain("JSON Schema");
    expect(prompt).toContain(GOOD);

    const res = await submitOpenAttempt(
      db,
      student,
      { taskId: "og-col-pose-threat", response: GOOD },
      { provider: new PastedReplyProvider(await chatReply(prompt, WireOpenSchema)) },
    );
    expect(res.verdict).toBe("MEETS");
    const attempt = await db.openTaskAttempt.findUniqueOrThrow({ where: { id: res.attemptId } });
    expect(attempt.provider).toBe("manual");
    expect(await db.aIUsageLog.findFirstOrThrow({ where: { studentId: student.id } })).toMatchObject({ model: "manual-paste", inputTokens: 0 });
  });

  it("a bad paste explains why, is not retried and stores nothing; the API budget does not apply", async () => {
    const student = await newStudent();
    const err = await errorOf(
      submitOpenAttempt(db, student, { taskId: "og-col-pose-threat", response: GOOD }, { provider: new PastedReplyProvider("Sorry, I can't help with that.") }),
    );
    expect(err?.code).toBe("INVALID");
    expect(err?.message).toMatch(/could not be used/);
    expect(await db.openTaskAttempt.count({ where: { studentId: student.id } })).toBe(0);
    expect(await db.aIUsageLog.count({ where: { studentId: student.id } })).toBe(1);

    const day = localDay(new Date(), student.timezone);
    await db.aIUsageLog.createMany({
      data: Array.from({ length: AI_POLICY.openChecksPerDay }, () => ({
        studentId: student.id, feature: "OPEN_PRODUCTION" as const, provider: "anthropic", model: "x", status: "SUCCESS" as const, localDay: day,
      })),
    });
    const prompt = await openManualPrompt(db, student, { taskId: "og-col-pose-threat", response: GOOD });
    const ok = await submitOpenAttempt(db, student, { taskId: "og-col-pose-threat", response: GOOD }, {
      provider: new PastedReplyProvider(await chatReply(prompt, WireOpenSchema)),
    });
    expect(ok.verdict).toBe("MEETS");
  });

  it("evaluates writing and checks revisions from pasted replies, with the same validation", async () => {
    const student = await newStudent();
    const sub = await submitPracticeWriting(db, student, { promptId: "wp-prac-t2-01", response: ESSAY });

    const prompt = await evaluationManualPrompt(db, student, sub.id);
    expect(prompt).toContain("Many people believes");

    // An edited reply that breaks the rules (a band outside 0–9) is rejected, and the text stays awaiting evaluation.
    const reply = JSON.parse((await chatReply(prompt, WireEvaluationSchema)).match(/\{[\s\S]*\}/)![0]);
    reply.criteria[0].band = 12;
    expect((await errorOf(evaluateSubmission(db, student, sub.id, { provider: new PastedReplyProvider(JSON.stringify(reply)) })))?.code).toBe("INVALID");
    expect((await db.writingSubmission.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe("AWAITING_EVALUATION");

    const ev = await evaluateSubmission(db, student, sub.id, { provider: new PastedReplyProvider(await chatReply(prompt, WireEvaluationSchema)) });
    expect(ev.provider).toBe("manual");

    const view = await getEvaluationView(db, student.id, sub.id);
    const item = view.evaluation!.feedback.find((f) => f.isError)!;
    const input = { feedbackId: item.id, revisedText: "Many people believe that public transport should be free." };
    const revPrompt = await revisionManualPrompt(db, student, input);
    expect(revPrompt).toContain(input.revisedText);
    const rev = await submitRevision(db, student, input, { provider: new PastedReplyProvider(await chatReply(revPrompt, WireRevisionSchema)) });
    expect(rev.verdict).toBe("FIXED");
  });

  it("never builds a manual prompt for another student's data", async () => {
    const [a, b] = [await newStudent(), await newStudent()];
    const sub = await submitPracticeWriting(db, a, { promptId: "wp-prac-t2-01", response: ESSAY });
    expect((await errorOf(evaluationManualPrompt(db, b, sub.id)))?.code).toBe("NOT_FOUND");
  });
});
