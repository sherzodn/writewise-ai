import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { getProgramme } from "@/server/services/programme";
import { getProgressSeries, programmeWeeks } from "@/server/services/reports";
import { Badge, Card, EmptyState, PageHeader, Progress } from "@/components/ui";
import { MASTERY_LABEL } from "@/components/labels";
import { UzText } from "@/components/uz-text";
import { BandTrendChart, WeeklyAccuracyChart, WeeklyMinutesChart, WeeklyMistakesChart } from "@/components/progress-charts";

export const metadata: Metadata = { title: "Progress" };

const PHASE_LABEL = {
  FOUNDATION: "Foundation and accuracy",
  SENTENCE_PARAGRAPH: "Sentence and paragraph mastery",
  TASK_DEVELOPMENT: "IELTS task development",
  PERFORMANCE: "Performance",
} as const;

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

export default async function ProgressPage() {
  const student = toStudentCtx(await requireStudent());
  const mode = student.languageMode;
  const programme = await getProgramme(db, student);
  if (!programme) {
    return (
      <div className="space-y-4">
        <PageHeader title="Progress" />
        <EmptyState title="Your 90-day programme starts with the diagnostic">
          Day 1 is the day you finish the diagnostic. Reports and charts are built from your own results after that.
        </EmptyState>
      </div>
    );
  }
  const [series, weeks] = [await getProgressSeries(db, student), programmeWeeks(programme)];
  const w = programme.weekDef;

  return (
    <div className="space-y-8">
      <PageHeader title="Progress" subtitle={`Day ${Math.min(programme.day, 90)} of 90${programme.finished ? " (programme complete)" : ""} · week ${programme.week} of 13 · ${PHASE_LABEL[programme.phase]}`} />

      <Card className="space-y-3" data-testid="programme-card">
        <Progress value={Math.min(programme.day, 90)} max={90} label="Programme progress" />
        <div>
          <p className="text-sm text-slate-500">Week {programme.week}</p>
          <p className="text-lg font-medium">{w.title}</p>
          <UzText mode={mode}>{w.titleUz}</UzText>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {w.objectives.map((o, i) => (
            <li key={o}>
              {o}
              <UzText mode={mode}>{w.objectivesUz[i]}</UzText>
            </li>
          ))}
        </ul>
        {programme.focusNames.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-600">Focus skills:</span>
            {programme.focusNames.map((f) => (
              <Badge key={f.code} tone={f.carriedOver ? "amber" : "blue"}>
                {f.name}
                {f.carriedOver ? " (carried over)" : ""}
              </Badge>
            ))}
          </div>
        )}
        {programme.focus.carriedOver.length > 0 && (
          <p className="text-xs text-slate-500">
            &quot;Carried over&quot; skills are from earlier weeks and still below 60% in recent practice, so they stay in focus before you move on.
          </p>
        )}
        <p className="text-xs text-slate-500">
          The weeks set the emphasis; your daily plan still follows your results. These are planning stages, not a promise of a band by a date.
        </p>
        <div className="flex flex-wrap gap-4 text-sm">
          <Link href="/checkpoint" className="text-brand-700 underline">
            Checkpoints{programme.nextCheckpointDay ? ` (next: day ${programme.nextCheckpointDay})` : ""}
          </Link>
          <Link href="/mock" className="text-brand-700 underline">Mock exams</Link>
        </div>
      </Card>

      <section aria-labelledby="reports-heading" className="space-y-3">
        <h2 id="reports-heading" className="text-lg font-semibold">Weekly reports</h2>
        <ol className="grid gap-2 sm:grid-cols-2">
          {weeks.map((wk) => (
            <li key={wk.week}>
              <Card className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">Week {wk.week}: {wk.title}</p>
                  <p className="text-xs text-slate-500">
                    {wk.startDay} – {wk.endDay}
                  </p>
                </div>
                {wk.status === "upcoming" ? (
                  <span className="text-xs text-slate-400">Upcoming</span>
                ) : (
                  <Link href={`/progress/week/${wk.week}`} className="shrink-0 text-sm text-brand-700 underline">
                    {wk.status === "current" ? "So far" : "Report"}
                  </Link>
                )}
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="charts-heading" className="space-y-4">
        <h2 id="charts-heading" className="text-lg font-semibold">Charts</h2>
        {series.evaluations.length >= 2 ? (
          <BandTrendChart data={series.evaluations} />
        ) : (
          <Card className="text-sm text-slate-600">
            The band chart appears after two evaluated texts ({series.evaluations.length} so far). One text is not enough to show a trend.
          </Card>
        )}
        {series.weeks.length > 0 && (
          <div className="grid gap-4 lg:grid-cols-2">
            <WeeklyMinutesChart data={series.weeks} />
            <WeeklyAccuracyChart data={series.weeks} />
            <WeeklyMistakesChart data={series.weeks} />
          </div>
        )}
      </section>

      <section aria-labelledby="skills-heading" className="space-y-3">
        <h2 id="skills-heading" className="text-lg font-semibold">Skills: start and now</h2>
        <p className="text-sm text-slate-600">Proficiency estimates (0–100%) from your answers: first measurement and current value.</p>
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-sm" data-testid="skills-table">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Skill</th>
                <th scope="col" className="px-4 py-2 font-medium">Start</th>
                <th scope="col" className="px-4 py-2 font-medium">Now</th>
                <th scope="col" className="px-4 py-2 font-medium">Evidence</th>
                <th scope="col" className="px-4 py-2 font-medium">State</th>
              </tr>
            </thead>
            <tbody>
              {series.skills.map((s) => {
                const delta = s.baseline !== null && s.current !== null ? s.current - s.baseline : null;
                return (
                  <tr key={s.code} className="border-t border-slate-100">
                    <th scope="row" className="px-4 py-2 text-left font-normal">{s.name}</th>
                    <td className="px-4 py-2 tabular-nums">{pct(s.baseline)}</td>
                    <td className="px-4 py-2 tabular-nums">
                      {pct(s.current)}
                      {delta !== null && Math.abs(delta) >= 0.05 && (
                        <span className={delta > 0 ? "ml-2 text-emerald-700" : "ml-2 text-rose-700"}>
                          {delta > 0 ? "▲" : "▼"} {Math.round(Math.abs(delta) * 100)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2 tabular-nums">{s.evidenceCount}</td>
                    <td className="px-4 py-2">
                      <Badge tone={MASTERY_LABEL[s.state]?.tone ?? "slate"}>{MASTERY_LABEL[s.state]?.label ?? s.state}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      </section>
    </div>
  );
}
