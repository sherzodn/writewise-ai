import Link from "next/link";
import { db } from "@/server/db";
import { aiMode } from "@/server/ai";
import type { StudentCtx } from "@/server/services/types";
import { listOpenAttempts, nextOpenTask, openAvailability, planBlockProgress, type OpenArea } from "@/server/services/open-production";
import { Alert, Badge, Card, EmptyState, Progress } from "@/components/ui";
import { OPEN_KIND_LABEL, OPEN_VERDICT_LABEL } from "@/components/labels";
import { OpenTaskRunner } from "./open-task-runner";

/** Shared server view for the Sentence Gym and the Paragraph Lab. */
export async function OpenArea({
  student,
  area,
  planItemParam,
  phraseFunction,
}: {
  student: StudentCtx;
  area: OpenArea;
  planItemParam?: string;
  phraseFunction?: string;
}) {
  const available = await openAvailability(db);
  if (!available[area]) {
    return (
      <Alert tone="warning">
        AI marking is turned off on this server, so open answers cannot be marked. Closed{" "}
        <Link href="/practice" className="underline">practice</Link> is still available.
      </Alert>
    );
  }
  const [task, attempts, progress] = await Promise.all([
    nextOpenTask(db, student, area, { phraseFunction }),
    listOpenAttempts(db, student.id, area),
    planItemParam ? planBlockProgress(db, student, planItemParam) : null,
  ]);
  const planItemId = progress && progress.area === area && progress.item.status !== "DONE" ? progress.item.id : undefined;

  return (
    <div className="space-y-6">
      {progress && progress.area === area && (
        <Card className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">Today&apos;s plan block</span>
            <span className="text-slate-600">
              {Math.min(progress.done, progress.target)} / {progress.target} task(s){progress.item.status === "DONE" ? " · done" : ""}
            </span>
          </div>
          <Progress value={Math.min(progress.done, progress.target)} max={progress.target} label="Plan block progress" />
        </Card>
      )}

      {task ? (
        <OpenTaskRunner key={area} task={task} mode={student.languageMode} planItemId={planItemId} manual={aiMode() === "manual"} />
      ) : (
        <EmptyState title="No task available">Try another focus, or come back later.</EmptyState>
      )}

      <section aria-labelledby="recent-open">
        <h2 id="recent-open" className="mb-3 text-lg font-semibold">
          Recent answers
        </h2>
        {attempts.length === 0 ? (
          <p className="text-sm text-slate-600">No answers yet.</p>
        ) : (
          <ul className="space-y-2">
            {attempts.map((a) => (
              <li key={a.id}>
                <Card className="py-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge tone={OPEN_VERDICT_LABEL[a.verdict].tone}>{OPEN_VERDICT_LABEL[a.verdict].label}</Badge>
                    <Badge>{OPEN_KIND_LABEL[a.task.kind]}</Badge>
                    <span className="text-slate-600">
                      {Math.round(a.score * 100)}% · {a.createdAt.toLocaleDateString("en-GB")}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-slate-700">{a.response}</p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
