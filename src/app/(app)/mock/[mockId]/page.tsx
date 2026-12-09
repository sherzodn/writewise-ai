import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { getMockExamView } from "@/server/services/mock-exam";
import { aiUsageToday } from "@/server/services/examiner";
import { ServiceError } from "@/server/services/types";
import { aiMode } from "@/server/ai";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { formatBand } from "@/components/labels";
import { EvaluateButton } from "../../writing/evaluate-button";
import { ManualEvaluate } from "../../writing/manual-evaluate";
import { MockRunner } from "./mock-runner";

export const metadata: Metadata = { title: "Mock exam" };

export default async function MockExamPage({ params, searchParams }: PageProps<"/mock/[mockId]">) {
  const { mockId } = await params;
  const sp = await searchParams;
  const student = toStudentCtx(await requireStudent());
  const view = await getMockExamView(db, student, mockId).catch((e) => {
    if (e instanceof ServiceError && e.code === "NOT_FOUND") notFound();
    throw e;
  });

  if (view.status === "IN_PROGRESS") {
    return (
      <div>
        <PageHeader title="Mock exam" subtitle="Task 1 and Task 2 · 60 minutes · switch between the tasks at any time" />
        <MockRunner
          mockId={view.id}
          deadlineAt={view.deadlineAt.toISOString()}
          serverNow={new Date().toISOString()}
          task1={view.task1.prompt}
          task2={view.task2.prompt}
        />
      </div>
    );
  }

  const ai = aiMode();
  const usage = ai === "api" ? await aiUsageToday(db, student) : null;
  const tasks = [
    { label: "Task 1", ...view.task1 },
    { label: "Task 2", ...view.task2 },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Mock exam results"
        subtitle={`${view.submittedAt?.toLocaleDateString("en-GB")}${view.checkpointNumber ? ` · Checkpoint ${view.checkpointNumber}` : ""}`}
      >
        <Link href="/mock" className="text-sm text-brand-700 underline">All mock exams</Link>
      </PageHeader>
      {sp.submitted && <Alert tone="success">Both tasks are submitted. Now ask the examiner to evaluate each one.</Alert>}
      {view.overtimeSec > 60 && (
        <Alert tone="warning">Submitted {Math.round(view.overtimeSec / 60)} minute(s) after the 60-minute limit. In the real test, writing stops at 60 minutes.</Alert>
      )}

      <Card className="flex flex-wrap items-center gap-6">
        <div>
          <p className="text-xs font-medium uppercase text-slate-500">Estimated writing band</p>
          <p className="text-4xl font-semibold text-brand-700" data-testid="mock-band">
            {view.estimatedBand !== null ? `~${formatBand(view.estimatedBand)}` : "—"}
          </p>
        </div>
        <p className="min-w-0 flex-1 text-sm text-slate-600">
          {view.estimatedBand !== null
            ? "Task 2 counts twice as much as Task 1, as in the real test. This is an AI estimate from one mock exam, not an official IELTS result."
            : "Shown when both tasks have been evaluated. Task 2 counts twice as much as Task 1."}
        </p>
      </Card>

      {usage && (
        <p className="text-sm text-slate-600">
          Evaluations used today: {usage.evaluations} of {usage.evaluationsLimit} (each task is one evaluation).
        </p>
      )}

      {tasks.map((t) => (
        <Card key={t.label} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="blue">{t.label}</Badge>
            {t.submission && (
              <span className={t.submission.wordCount < t.prompt.minWords ? "text-sm text-amber-700" : "text-sm text-slate-600"}>
                {t.submission.wordCount} words{t.submission.wordCount < t.prompt.minWords ? ` (below ${t.prompt.minWords})` : ""}
                {t.submission.timeSpentSec ? ` · about ${Math.round(t.submission.timeSpentSec / 60)} min` : ""}
              </span>
            )}
            {t.band !== null && <Badge tone="green">~{formatBand(t.band)} (estimate)</Badge>}
          </div>
          <p className="text-sm font-medium">{t.prompt.prompt}</p>
          {t.submission && (
            <details className="text-sm">
              <summary className="cursor-pointer text-brand-700">Your answer</summary>
              <p className="mt-2 whitespace-pre-wrap text-slate-700">{t.submission.response}</p>
            </details>
          )}
          {t.submission &&
            (t.band !== null ? (
              <Link href={`/writing/${t.submission.id}`} className="text-sm text-brand-700 underline">
                Open the full evaluation and revise flagged sentences
              </Link>
            ) : t.submission.status === "EVALUATING" ? (
              <Alert tone="info">An evaluation is in progress. Refresh in a minute.</Alert>
            ) : ai === "api" ? (
              <EvaluateButton submissionId={t.submission.id} label={`Evaluate ${t.label}`} stay />
            ) : ai === "manual" ? (
              <ManualEvaluate submissionId={t.submission.id} />
            ) : (
              <Alert tone="warning">The AI examiner is not configured on this server.</Alert>
            ))}
        </Card>
      ))}
    </div>
  );
}
