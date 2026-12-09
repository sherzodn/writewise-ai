import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { aiMode } from "@/server/ai";
import { aiUsageToday, getEvaluationView } from "@/server/services/examiner";
import { toStudentCtx } from "@/server/services/profile";
import { ServiceError } from "@/server/services/types";
import { CRITERION_LABEL, type CheckedEvaluation } from "@/domain/writing-evaluation";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { UzText } from "@/components/uz-text";
import { FEEDBACK_CATEGORY_LABEL, formatBand, REVISION_VERDICT_LABEL, WRITING_CONTEXT_LABEL } from "@/components/labels";
import { EvaluateButton } from "../evaluate-button";
import { ManualEvaluate } from "../manual-evaluate";
import { RevisionForm } from "./revision-form";
import { Task1VisualSchema } from "@/domain/task1-visual";
import { Task1VisualView } from "@/components/task1-visual";

export const metadata: Metadata = { title: "Writing evaluation" };

type StoredResult = Omit<CheckedEvaluation, "sentenceFeedback">;

export default async function SubmissionPage({ params, searchParams }: PageProps<"/writing/[submissionId]">) {
  const student = await requireStudent();
  const { submissionId } = await params;
  const sp = await searchParams;
  let sub;
  try {
    sub = await getEvaluationView(db, student.id, submissionId);
  } catch (e) {
    if (e instanceof ServiceError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const mode = student.languageMode;
  const ev = sub.evaluation;
  const parsedVisual = sub.visualSnapshot ? Task1VisualSchema.safeParse(sub.visualSnapshot) : null;
  const visual = parsedVisual?.success ? parsedVisual.data : null;

  if (!ev) {
    const ai = aiMode();
    const usage = await aiUsageToday(db, toStudentCtx(student));
    return (
      <div className="space-y-6">
        <PageHeader title="Your writing" subtitle={`${sub.wordCount} words · ${sub.createdAt.toLocaleDateString("en-GB")}`}>
          <Link href="/writing" className="text-sm text-brand-700 underline">
            All submissions
          </Link>
        </PageHeader>
        {sp.saved && <Alert tone="success">Saved ({sub.wordCount} words).</Alert>}
        <Card>
          <p className="text-sm font-medium">{sub.promptSnapshot}</p>
          {visual && (
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-brand-700">Show the visual</summary>
              <div className="mt-2">
                <Task1VisualView visual={visual} />
              </div>
            </details>
          )}
          <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{sub.response}</p>
        </Card>
        {sub.status === "EVALUATING" ? (
          <Alert tone="info">An evaluation of this text is in progress. Refresh the page in a minute.</Alert>
        ) : ai === "api" ? (
          <Card className="space-y-3">
            <p className="text-sm text-slate-700">
              The AI examiner gives an <strong>estimated</strong> band for each of the four criteria, marks specific sentences, and
              asks you to revise them yourself. Evaluations used today: {usage.evaluations} of {usage.evaluationsLimit}.
            </p>
            <EvaluateButton submissionId={sub.id} />
          </Card>
        ) : ai === "manual" ? (
          <Card className="space-y-3">
            <p className="text-sm text-slate-700">
              This server has no AI key, so the evaluation runs in <strong>your own Claude chat</strong>: copy one prompt, paste it into
              Claude, and paste the reply back. The app checks the reply (four criteria, quotes from your text) before saving it. Bands
              are <strong>estimates</strong>.
            </p>
            <ManualEvaluate submissionId={sub.id} />
          </Card>
        ) : (
          <Alert tone="warning">
            The AI examiner is not configured on this server yet (missing API key). Your text is saved and can be evaluated later.
          </Alert>
        )}
      </div>
    );
  }

  const result = ev.result as unknown as StoredResult;
  const errors = ev.feedback.filter((f) => f.isError);
  const style = ev.feedback.filter((f) => !f.isError);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Writing evaluation"
        subtitle={`${sub.taskType === "TASK1" ? "Task 1" : "Task 2"} · ${WRITING_CONTEXT_LABEL[sub.context] ?? sub.context} · ${sub.wordCount} words · ${ev.createdAt.toLocaleDateString("en-GB")}`}
      >
        <Link href="/writing" className="text-sm text-brand-700 underline">
          All submissions
        </Link>
      </PageHeader>

      <Card className="flex flex-wrap items-center gap-6">
        <div>
          <p className="text-xs font-medium uppercase text-slate-500">Estimated overall band</p>
          <p className="text-4xl font-semibold text-brand-700" data-testid="overall-band">
            ~{formatBand(ev.overallBand)}
          </p>
        </div>
        <p className="min-w-0 flex-1 text-sm text-slate-600">
          This is an AI <strong>estimate</strong> from one piece of writing, not an official IELTS result.
          {ev.provider === "manual" && <> It was produced in your own Claude chat (manual mode) and checked by the app.</>} Confidence:{" "}
          <strong>{result.confidenceAndLimitations.confidence.toLowerCase()}</strong>.
          {result.confidenceAndLimitations.notes.length > 0 && <> {result.confidenceAndLimitations.notes.join(" ")}</>}
        </p>
      </Card>

      <section aria-labelledby="criteria-heading" className="space-y-3">
        <h2 id="criteria-heading" className="text-lg font-semibold">The four criteria</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {result.criteria.map((c) => (
            <Card key={c.criterion}>
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-medium">{CRITERION_LABEL[c.criterion]}</h3>
                <span className="text-lg font-semibold" aria-label={`Estimated band ${formatBand(c.band)}`}>
                  ~{formatBand(c.band)}
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-700">{c.feedback}</p>
              {c.evidence.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm text-slate-600">
                  {c.evidence.map((q, i) => (
                    <li key={i} className="border-l-2 border-slate-200 pl-2 italic">
                      &ldquo;{q}&rdquo;
                    </li>
                  ))}
                </ul>
              )}
              {c.improvements.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-sm">
                  {c.improvements.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
      </section>

      {result.strengths.length > 0 && (
        <section aria-labelledby="strengths-heading">
          <h2 id="strengths-heading" className="mb-3 text-lg font-semibold">What you did well</h2>
          <Card>
            <ul className="space-y-2 text-sm">
              {result.strengths.map((s, i) => (
                <li key={i}>
                  <strong>{s.point}</strong>
                  {s.example && <span className="block italic text-slate-600">&ldquo;{s.example}&rdquo;</span>}
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      {result.priorityActions.length > 0 && (
        <section aria-labelledby="actions-heading">
          <h2 id="actions-heading" className="mb-3 text-lg font-semibold">Priority actions</h2>
          <Card>
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {result.priorityActions.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ol>
          </Card>
        </section>
      )}

      <section aria-labelledby="sentences-heading" className="space-y-3">
        <h2 id="sentences-heading" className="text-lg font-semibold">Revise these passages ({errors.length})</h2>
        <p className="text-sm text-slate-600">
          Rewrite each passage yourself first. The suggested correction is hidden until you ask for it. Errors are added to your
          Mistake Bank.
        </p>
        {errors.length === 0 && <p className="text-sm text-slate-600">No sentence-level errors were flagged.</p>}
        {errors.map((f) => {
          const cat = FEEDBACK_CATEGORY_LABEL[f.category];
          const last = f.revisions[0];
          return (
            <Card key={f.id} data-testid="feedback-item">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={cat.tone}>{cat.label}</Badge>
                {last && <Badge tone={REVISION_VERDICT_LABEL[last.verdict].tone}>{REVISION_VERDICT_LABEL[last.verdict].label}</Badge>}
              </div>
              <p className="mt-2 text-sm">
                <span className="text-xs font-medium uppercase text-rose-700">You wrote</span>
                <br />
                {f.original}
              </p>
              <p className="mt-2 text-sm text-slate-700">{f.explanation}</p>
              <UzText mode={mode}>{f.explanationUz}</UzText>
              <p className="mt-2 text-sm">
                <span className="font-medium">Practice: </span>
                {f.practicePrompt}
              </p>
              <RevisionForm feedbackId={f.id} original={f.original} corrected={f.corrected} manual={aiMode() === "manual"} />
            </Card>
          );
        })}
      </section>

      {style.length > 0 && (
        <section aria-labelledby="style-heading" className="space-y-3">
          <h2 id="style-heading" className="text-lg font-semibold">Optional style improvements</h2>
          <p className="text-sm text-slate-600">These sentences are not wrong. They are ideas for sounding more natural or concise.</p>
          {style.map((f) => (
            <Card key={f.id}>
              <p className="text-sm italic">&ldquo;{f.original}&rdquo;</p>
              <p className="mt-1 text-sm text-slate-700">{f.explanation}</p>
              <UzText mode={mode}>{f.explanationUz}</UzText>
              {f.alternative && (
                <p className="mt-1 text-sm">
                  <span className="font-medium">Alternative: </span>
                  {f.alternative}
                </p>
              )}
            </Card>
          ))}
        </section>
      )}

      {result.recurringErrors.length > 0 && (
        <section aria-labelledby="recurring-heading">
          <h2 id="recurring-heading" className="mb-3 text-lg font-semibold">Recurring patterns</h2>
          <Card>
            <ul className="space-y-2 text-sm">
              {result.recurringErrors.map((r, i) => (
                <li key={i}>
                  <strong>{r.pattern}</strong> ({r.occurrences}×): {r.description}
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      <section aria-labelledby="text-heading">
        <h2 id="text-heading" className="mb-3 text-lg font-semibold">Your text</h2>
        <Card>
          <p className="text-sm font-medium">{sub.promptSnapshot}</p>
          {visual && (
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-brand-700">Show the visual</summary>
              <div className="mt-2">
                <Task1VisualView visual={visual} />
              </div>
            </details>
          )}
          <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{sub.response}</p>
        </Card>
        <p className="mt-2 text-xs text-slate-500">
          Evaluated by {ev.model} with prompt {ev.promptVersionId} (schema {ev.outputSchema}).
          {ev.droppedItems > 0 && ` ${ev.droppedItems} unverifiable comment(s) were discarded.`}
        </p>
      </section>
    </div>
  );
}
