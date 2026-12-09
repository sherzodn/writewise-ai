import type { Metadata } from "next";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { listSubmissions, pickPracticePrompt } from "@/server/services/writing";
import { getPlanItemForStudent } from "@/server/services/plan";
import { getProgramme } from "@/server/services/programme";
import { toStudentCtx } from "@/server/services/profile";
import Link from "next/link";
import { Badge, Card, PageHeader } from "@/components/ui";
import { formatBand, WRITING_CONTEXT_LABEL } from "@/components/labels";
import { isAiConfigured } from "@/server/ai";
import { EvaluateButton } from "./evaluate-button";
import { PracticeWriting } from "./practice-writing";
import { Task1VisualSchema } from "@/domain/task1-visual";
import { cn } from "@/components/ui";

const TASK_FILTERS = [
  { id: undefined, label: "Next suggested" },
  { id: "TASK1", label: "Task 1 (visual)" },
  { id: "TASK2", label: "Task 2 (essay)" },
] as const;

export const metadata: Metadata = { title: "Writing" };

export default async function WritingPage({ searchParams }: PageProps<"/writing">) {
  const student = await requireStudent();
  const sp = await searchParams;
  const planItemParam = typeof sp.planItem === "string" ? sp.planItem : undefined;
  const planItem = planItemParam ? await getPlanItemForStudent(db, student.id, planItemParam) : null;
  const taskParam = sp.task === "TASK1" || sp.task === "TASK2" ? sp.task : undefined;
  const programme = await getProgramme(db, toStudentCtx(student));
  const prefer = programme ? { taskType: programme.weekDef.writingTaskType, questionTypes: programme.weekDef.questionTypes } : undefined;
  const [prompt, submissions] = await Promise.all([pickPracticePrompt(db, student.id, taskParam, prefer), listSubmissions(db, student.id)])
  const aiReady = isAiConfigured();
  const visual = prompt.visual ? Task1VisualSchema.safeParse(prompt.visual) : null;
  const withPlan = (task?: string) => {
    const q = new URLSearchParams();
    if (task) q.set("task", task);
    if (planItemParam) q.set("planItem", planItemParam);
    const s = q.toString();
    return s ? `/writing?${s}` : "/writing";
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Writing practice"
        subtitle="Task 1: report the main features of a visual. Task 2: an introduction and one developed body paragraph. Aim for clarity and accuracy, not length."
      />
      <nav aria-label="Task type" className="flex flex-wrap gap-2">
        {TASK_FILTERS.map((f) => (
          <Link
            key={f.label}
            href={withPlan(f.id)}
            aria-current={taskParam === f.id ? "page" : undefined}
            className={cn(
              "rounded-full px-3 py-1 text-sm ring-1",
              taskParam === f.id ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50",
            )}
          >
            {f.label}
          </Link>
        ))}
      </nav>
      <PracticeWriting
        key={prompt.id}
        promptId={prompt.id}
        planItemId={planItem?.activity === "WRITING" && planItem.status !== "DONE" ? planItem.id : undefined}
        prompt={{
          text: prompt.prompt,
          instructions: prompt.instructions,
          minWords: prompt.minWords,
          timeMinutes: prompt.timeMinutes,
          taskType: prompt.taskType,
          visual: visual?.success ? visual.data : null,
        }}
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
                    <Badge>{WRITING_CONTEXT_LABEL[s.context] ?? s.context}</Badge>
                    <Badge>{s.taskType === "TASK1" ? "Task 1" : "Task 2"}</Badge>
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
