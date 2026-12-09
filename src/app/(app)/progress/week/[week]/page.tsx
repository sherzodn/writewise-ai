import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { getWeeklyReport } from "@/server/services/reports";
import { ServiceError } from "@/server/services/types";
import { Alert, Card, PageHeader } from "@/components/ui";
import { formatBand, WRITING_CONTEXT_LABEL } from "@/components/labels";
import { UzText } from "@/components/uz-text";
import { REPORT_POLICY } from "@/domain/weekly-report";

export const metadata: Metadata = { title: "Weekly report" };

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
/** A rate from very few items is not meaningful: show it only from REPORT_POLICY.minForRate items. */
const rate = (num: number, den: number) => (den >= REPORT_POLICY.minForRate ? pct(num / den) : "—");
const few = (den: number, unit: string) => (den > 0 && den < REPORT_POLICY.minForRate ? `only ${den} ${unit}: too few to judge` : `${den} ${unit}`);

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card className="py-3">
      <p className="text-xs font-medium uppercase text-slate-500">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {note && <p className="text-xs text-slate-500">{note}</p>}
    </Card>
  );
}

export default async function WeekReportPage({ params }: PageProps<"/progress/week/[week]">) {
  const { week } = await params;
  const n = Number(week);
  if (!Number.isInteger(n) || n < 1 || n > 13) notFound();
  const student = toStudentCtx(await requireStudent());
  const mode = student.languageMode;
  const { data: r, live } = await getWeeklyReport(db, student, n).catch((e) => {
    if (e instanceof ServiceError && e.code === "NOT_FOUND") notFound();
    throw e;
  });

  return (
    <div className="space-y-6">
      <PageHeader title={`Week ${r.week} report`} subtitle={`${r.startDay} – ${r.endDay} · ${r.focusTitle}`}>
        <Link href="/progress" className="text-sm text-brand-700 underline">Progress</Link>
      </PageHeader>
      {live && <Alert tone="info">This week is still running (day {r.daysElapsed} of 7): the report shows the week so far.</Alert>}

      <section aria-labelledby="recs" className="space-y-2">
        <h2 id="recs" className="text-lg font-semibold">Recommendations</h2>
        <ol className="space-y-2" data-testid="recommendations">
          {r.recommendations.map((rec) => (
            <li key={rec.en}>
              <Card className="py-3">
                <p>{rec.en}</p>
                <UzText mode={mode}>{rec.uz}</UzText>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="numbers" className="space-y-2">
        <h2 id="numbers" className="text-lg font-semibold">The week in numbers</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Plan completed" value={pct(r.completionRate)} note={`${r.plan.doneMinutes} of ${r.plan.plannedMinutes} min`} />
          <Stat label="Active days" value={`${r.activeDays}`} note={`of ${r.daysElapsed}`} />
          <Stat label="Closed accuracy" value={rate(r.closed.correct, r.closed.attempts)} note={few(r.closed.attempts, "questions")} />
          <Stat label="Vocabulary recall" value={rate(r.vocab.recalled, r.vocab.reviews)} note={few(r.vocab.reviews, "reviews")} />
          <Stat label="Collocation recall" value={rate(r.collocations.recalled, r.collocations.reviews)} note={few(r.collocations.reviews, "reviews")} />
          <Stat label="Gym / Lab answers" value={`${r.open.attempts}`} note={r.open.meanScore !== null ? `mean rubric score ${pct(r.open.meanScore)}` : undefined} />
          <Stat label="Texts written" value={`${r.writing.submissions}`} note={`${r.mocks.submitted} mock exam(s)`} />
          <Stat label="Mistakes recorded" value={`${r.mistakes.occurrences}`} note={`${r.mistakes.newPatterns} new pattern(s)`} />
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-2">
          <h2 className="font-semibold">Skills that changed</h2>
          {r.improved.length + r.declined.length === 0 ? (
            <p className="text-sm text-slate-600">No skill estimate moved by 5 points or more this week.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {r.improved.map((s) => (
                <li key={s.code}>
                  <span className="text-emerald-700">▲</span> {s.name}: {pct(s.before)} → {pct(s.after)}
                </li>
              ))}
              {r.declined.map((s) => (
                <li key={s.code}>
                  <span className="text-rose-700">▼</span> {s.name}: {pct(s.before)} → {pct(s.after)}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-slate-500">Proficiency estimates from practice, not IELTS bands.</p>
        </Card>
        <Card className="space-y-2">
          <h2 className="font-semibold">Most repeated mistakes</h2>
          {r.mistakes.top.length === 0 ? (
            <p className="text-sm text-slate-600">No mistakes recorded this week.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {r.mistakes.top.map((m) => (
                <li key={m.patternKey}>
                  {m.title} <span className="text-slate-500">({m.count}×)</span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/mistakes" className="text-sm text-brand-700 underline">Mistake Bank</Link>
        </Card>
      </div>

      {r.writing.evaluations.length > 0 && (
        <Card className="space-y-2">
          <h2 className="font-semibold">Evaluated writing (estimates)</h2>
          <ul className="space-y-1 text-sm">
            {r.writing.evaluations.map((e, i) => (
              <li key={i}>
                {e.day} · {e.taskType === "TASK1" ? "Task 1" : "Task 2"} · {WRITING_CONTEXT_LABEL[e.context] ?? e.context}: ~{formatBand(e.overall)}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
