import type { Metadata } from "next";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { listSubmissions, pickPracticePrompt } from "@/server/services/writing";
import { getPlanItemForStudent } from "@/server/services/plan";
import Link from "next/link";
import { Badge, Card, PageHeader } from "@/components/ui";
import { formatBand } from "@/components/labels";
import { isAiConfigured } from "@/server/ai";
import { EvaluateButton } from "./evaluate-button";
import { PracticeWriting } from "./practice-writing";

export const metadata: Metadata = { title: "Writing" };

export default async function WritingPage({ searchParams }: PageProps<"/writing">) {
  const student = await requireStudent();
  const sp = await searchParams;
  const planItemParam = typeof sp.planItem === "string" ? sp.planItem : undefined;
  const planItem = planItemParam ? await getPlanItemForStudent(db, student.id, planItemParam) : null;
  const [prompt, submissions] = await Promise.all([pickPracticePrompt(db, student.id), listSubmissions(db, student.id)]);
  const aiReady = isAiConfigured();

  return (
    <div className="space-y-8">
      <PageHeader title="Writing practice" subtitle="Write an introduction and one well-developed body paragraph. Aim for clarity and accuracy, not length." />
      <PracticeWriting
        key={prompt.id}
        promptId={prompt.id}
        planItemId={planItem?.activity === "WRITING" && planItem.status !== "DONE" ? planItem.id : undefined}
        prompt={{ text: prompt.prompt, instructions: prompt.instructions, minWords: prompt.minWords, timeMinutes: prompt.timeMinutes }}
      />

      <section aria-labelledby="subs-heading">
        <h2 id="subs-heading" className="mb-3 text-lg font-semibold">Your submissions</h2>
        {submissions.length === 0 ? (
          <p className="text-sm text-slate-600">No submissions yet.</p>
        ) : (
          <ul className="space-y-3">
            {submissions.map((s) => (
              <li key={s.id}>
                <Card>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge>{s.context === "DIAGNOSTIC" ? "Diagnostic" : "Practice"}</Badge>
                    {s.evaluation ? (
                      <Badge tone="green">Estimated band ~{formatBand(s.evaluation.overallBand)}</Badge>
                    ) : s.status === "EVALUATING" ? (
                      <Badge tone="blue">Evaluating…</Badge>
                    ) : (
                      <Badge tone="amber">Not evaluated yet</Badge>
                    )}
                    <span className="text-slate-600">
                      {s.wordCount} words · {s.createdAt.toLocaleDateString("en-GB")}
                      {s.timeSpentSec ? ` · ${Math.round(s.timeSpentSec / 60)} min` : ""}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-medium">{s.promptSnapshot}</p>
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer text-brand-700">Show your text</summary>
                    <p className="mt-2 whitespace-pre-wrap text-slate-700">{s.response}</p>
                  </details>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    {s.evaluation ? (
                      <Link href={`/writing/${s.id}`} className="text-sm font-medium text-brand-700 underline">
                        View feedback and revise
                      </Link>
                    ) : s.status === "AWAITING_EVALUATION" && aiReady ? (
                      <EvaluateButton submissionId={s.id} />
                    ) : (
                      <Link href={`/writing/${s.id}`} className="text-sm text-brand-700 underline">
                        Open
                      </Link>
                    )}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
