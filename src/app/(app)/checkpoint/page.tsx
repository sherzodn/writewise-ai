import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { checkpointComparison, getCheckpointState } from "@/server/services/checkpoints";
import { getSessionView } from "@/server/services/practice";
import { ExerciseRunner } from "@/components/exercise-runner";
import { Alert, Card, EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { formatBand } from "@/components/labels";
import { UzText } from "@/components/uz-text";
import { startCheckpointAction } from "../actions";

export const metadata: Metadata = { title: "Checkpoint" };

export default async function CheckpointPage() {
  const student = toStudentCtx(await requireStudent());
  const mode = student.languageMode;
  const { programme, open, all } = await getCheckpointState(db, student);

  if (!programme) {
    return (
      <div className="space-y-4">
        <PageHeader title="Checkpoints" />
        <EmptyState title="Complete the diagnostic first">Checkpoints at days 30, 60 and 90 compare your progress with the diagnostic.</EmptyState>
      </div>
    );
  }

  if (open) {
    const view = await getSessionView(db, student, open.studySessionId);
    return (
      <div>
        <PageHeader title={`Checkpoint ${open.number}: retest`} subtitle={`Day ${open.number * 30} · the diagnostic questions again · answers are shown at the end`} />
        <ExerciseRunner
          view={view}
          mode={mode}
          hideFeedback
          finished={
            <Card className="space-y-3">
              <p className="font-medium">Retest finished</p>
              <p className="text-sm text-slate-600">
                Your answers are saved. The second part of the checkpoint is a timed mock exam (60 minutes). You can take it now or
                later from today&apos;s plan.
              </p>
              <div className="flex flex-wrap gap-2">
                <Link href="/checkpoint" className={buttonClass("primary")}>See the comparison</Link>
                <Link href="/mock" className={buttonClass("secondary")}>Mock exam</Link>
              </div>
            </Card>
          }
        />
      </div>
    );
  }

  const columns = await checkpointComparison(db, student);
  const skillRows = [...new Map(columns.flatMap((c) => c.skills.map((s) => [s.skillCode, s.skillName] as const))).entries()];
  const awaiting = all.find((c) => c.completedAt && c.mockExam?.status !== "SUBMITTED");

  return (
    <div className="space-y-6">
      <PageHeader title="Checkpoints" subtitle={`Programme day ${programme.day} · checkpoints at days 30, 60 and 90`} />

      {programme.checkpointDue ? (
        <Card className="space-y-3 border-l-4 border-l-brand-600">
          <p className="font-medium">Checkpoint {programme.checkpointDue} is due</p>
          <p className="text-sm text-slate-600">
            Part 1: the {programme.checkpointDue === 1 ? "diagnostic" : "same"} closed questions again (about 30 minutes; answers are shown at
            the end). Part 2: a timed mock exam (Task 1 + Task 2, 60 minutes).
          </p>
          <UzText mode={mode}>1-qism: diagnostika savollari qaytadan (~30 daqiqa). 2-qism: vaqtli mock imtihon (60 daqiqa).</UzText>
          <form action={startCheckpointAction}>
            <button type="submit" className={buttonClass("primary")}>Start the retest</button>
          </form>
        </Card>
      ) : (
        programme.nextCheckpointDay && (
          <Alert tone="info">Next checkpoint: day {programme.nextCheckpointDay} (in {programme.nextCheckpointDay - programme.day} day(s)).</Alert>
        )
      )}
      {awaiting && (
        <Alert tone="warning">
          Checkpoint {awaiting.number} still needs its mock exam. <Link href="/mock" className="underline">Take the mock exam</Link>.
        </Alert>
      )}

      {columns.length > 0 && (
        <section aria-labelledby="cmp-heading" className="space-y-2">
          <h2 id="cmp-heading" className="text-lg font-semibold">Diagnostic and checkpoints compared</h2>
          <p className="text-sm text-slate-600">
            The closed questions are the same each time, so the scores are directly comparable. Because you have seen them before, some
            improvement can come from familiarity; the mock exams and your daily practice are the stronger evidence. Percentages are
            practice accuracy, not IELTS bands.
          </p>
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm" data-testid="checkpoint-table">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Skill</th>
                  {columns.map((c) => (
                    <th key={c.label} scope="col" className="px-4 py-2 font-medium">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {skillRows.map(([code, name]) => (
                  <tr key={code} className="border-t border-slate-100">
                    <th scope="row" className="px-4 py-2 text-left font-normal">{name}</th>
                    {columns.map((c) => {
                      const s = c.skills.find((x) => x.skillCode === code);
                      return (
                        <td key={c.label} className="px-4 py-2 tabular-nums">
                          {s ? `${s.correct}/${s.total} (${Math.round((s.correct / s.total) * 100)}%)` : "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="border-t-2 border-slate-200">
                  <th scope="row" className="px-4 py-2 text-left font-medium">Writing (estimated band)</th>
                  {columns.map((c) => (
                    <td key={c.label} className="px-4 py-2">
                      <span className="font-medium tabular-nums">{c.writingBand !== null ? `~${formatBand(c.writingBand)}` : "—"}</span>
                      <span className="block text-xs text-slate-500">{c.writingNote}</span>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </Card>
        </section>
      )}
    </div>
  );
}
