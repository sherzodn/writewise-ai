import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { languageSuggestion, toStudentCtx } from "@/server/services/profile";
import { getProgramme } from "@/server/services/programme";
import { getOrCreateTodayPlan } from "@/server/services/plan";
import { getSkillProfile } from "@/server/services/skills";
import { countVocabulary } from "@/server/services/vocabulary";
import { listMistakes } from "@/server/services/mistakes";
import { isProvisional } from "@/domain/mastery";
import { Badge, Card, PageHeader, buttonClass } from "@/components/ui";
import { ACTIVITY_LABEL, MASTERY_LABEL, MISTAKE_STATUS } from "@/components/labels";
import { UzText } from "@/components/uz-text";
import { acceptLanguageModeAction, dismissLanguageSuggestionAction, startPlanItemAction } from "./actions";

const MODE_LABEL = { BILINGUAL: "Bilingual", ENGLISH_DOMINANT: "English-dominant", IMMERSION: "English immersion" } as const;

export const metadata: Metadata = { title: "Today" };

export default async function DashboardPage() {
  const profile = await requireStudent();
  const student = toStudentCtx(profile);
  const [plan, skills, vocab, mistakes, programme, suggestion] = await Promise.all([
    getOrCreateTodayPlan(db, student),
    getSkillProfile(db, student.id),
    countVocabulary(db, student.id),
    listMistakes(db, student.id),
    getProgramme(db, student),
    languageSuggestion(db, student),
  ]);
  const done = plan.items.filter((i) => i.status === "DONE").reduce((a, i) => a + i.minutes, 0);
  const mode = student.languageMode;
  const topMistakes = mistakes.filter((m) => m.status !== "RESOLVED").slice(0, 3);

  return (
    <div className="space-y-8">
      <PageHeader
        title={`Salom, ${profile.displayName}!`}
        subtitle={`Target: IELTS Writing Band ${profile.targetBand.toString()} · ${plan.totalMinutes} of ${plan.budgetMinutes} minutes planned today · ${done} min done`}
      />

      {!student.diagnosticCompletedAt && (
        <Card className="border-l-4 border-l-brand-600">
          <p className="font-medium">Start with the diagnostic</p>
          <p className="mt-1 text-sm text-slate-600">
            Your plan is personalised from evidence. Until the diagnostic is done, no skill level is assumed.
          </p>
          <UzText mode={mode}>Diagnostikadan boshlang — u tugaguncha hech qanday daraja taxmin qilinmaydi.</UzText>
        </Card>
      )}

      {programme && (
        <Card className="flex flex-wrap items-center justify-between gap-3" data-testid="week-card">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-500">
              Day {Math.min(programme.day, 90)} of 90 · Week {programme.week} of 13
              {programme.nextCheckpointDay ? ` · next checkpoint: day ${programme.nextCheckpointDay}` : ""}
            </p>
            <p className="font-medium">{programme.weekDef.title}</p>
            <UzText mode={mode}>{programme.weekDef.titleUz}</UzText>
          </div>
          <Link href="/progress" className={buttonClass("secondary")}>
            Progress and reports
          </Link>
        </Card>
      )}

      {suggestion && (
        <Card className="space-y-2 border-l-4 border-l-amber-500" data-testid="language-suggestion">
          <p className="font-medium">
            Suggestion: try {MODE_LABEL[suggestion.mode]} mode
          </p>
          <p className="text-sm text-slate-600">{suggestion.reason}</p>
          <UzText mode={mode}>{suggestion.reasonUz}</UzText>
          <div className="flex flex-wrap gap-2">
            <form action={acceptLanguageModeAction}>
              <input type="hidden" name="mode" value={suggestion.mode} />
              <button type="submit" className={buttonClass("primary")}>
                Switch to {MODE_LABEL[suggestion.mode]}
              </button>
            </form>
            <form action={dismissLanguageSuggestionAction}>
              <button type="submit" className={buttonClass("secondary")}>
                Not now
              </button>
            </form>
          </div>
          <p className="text-xs text-slate-500">You can change the mode at any time in Settings.</p>
        </Card>
      )}

      <section aria-labelledby="plan-heading">
        <h2 id="plan-heading" className="mb-3 text-lg font-semibold">
          Today&apos;s plan
        </h2>
        <ol className="space-y-3">
          {plan.items.map((item) => (
            <li key={item.id}>
              <Card className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {ACTIVITY_LABEL[item.activity]}
                      {item.skill && ["GRAMMAR", "SENTENCE", "COLLOCATIONS"].includes(item.activity) ? `: ${item.skill.name}` : ""}
                    </span>
                    <Badge>{item.minutes} min</Badge>
                    {item.status === "DONE" && <Badge tone="green">Done</Badge>}
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{item.reason}</p>
                  <UzText mode={mode}>{item.reasonUz}</UzText>
                </div>
                {item.status !== "DONE" && (
                  <form action={startPlanItemAction}>
                    <input type="hidden" name="itemId" value={item.id} />
                    <button type="submit" className={buttonClass("primary")}>
                      Start
                    </button>
                  </form>
                )}
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-6 md:grid-cols-3">
        <section aria-labelledby="skills-heading" className="md:col-span-2">
          <h2 id="skills-heading" className="mb-3 text-lg font-semibold">
            Skill profile
          </h2>
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Skill</th>
                  <th scope="col" className="px-4 py-2 font-medium">Level</th>
                  <th scope="col" className="px-4 py-2 font-medium">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {skills.map((s) => {
                  const m = MASTERY_LABEL[s.masteryState];
                  const provisional = isProvisional({ ...s, lastPracticeDay: null });
                  return (
                    <tr key={s.skill.id} className="border-t border-slate-100">
                      <td className="px-4 py-2">{s.skill.name}</td>
                      <td className="px-4 py-2">
                        <Badge tone={m.tone}>{m.label}</Badge>
                        {provisional && <span className="ml-2 text-xs text-slate-500">provisional</span>}
                      </td>
                      <td className="px-4 py-2 text-slate-600">
                        {s.evidenceCount > 0 ? `${s.evidenceCount} answers · ${s.distinctDays} day(s)` : s.skill.category === "IELTS_CRITERION" ? "From evaluated writing" : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </section>

        <div className="space-y-6">
          <section aria-labelledby="vocab-heading">
            <h2 id="vocab-heading" className="mb-3 text-lg font-semibold">Vocabulary</h2>
            <Card>
              <p className="text-3xl font-semibold">{vocab.due}</p>
              <p className="text-sm text-slate-600">cards due · {vocab.learned} words started · {vocab.newAvailable} new</p>
              <Link href="/vocabulary" className={buttonClass("secondary", "mt-3 w-full")}>Review</Link>
            </Card>
          </section>
          <section aria-labelledby="mistakes-heading">
            <h2 id="mistakes-heading" className="mb-3 text-lg font-semibold">Recurring mistakes</h2>
            <Card>
              {topMistakes.length === 0 ? (
                <p className="text-sm text-slate-600">No mistakes recorded yet.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {topMistakes.map((m) => (
                    <li key={m.id} className="flex items-start justify-between gap-2">
                      <span>{m.title}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        <Badge tone={MISTAKE_STATUS[m.status].tone}>{m.occurrenceCount}×</Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <Link href="/mistakes" className={buttonClass("secondary", "mt-3 w-full")}>Open Mistake Bank</Link>
            </Card>
          </section>
        </div>
      </div>
    </div>
  );
}
