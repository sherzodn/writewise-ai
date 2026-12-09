import type { Metadata } from "next";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import Link from "next/link";
import { listMistakes, practiceAvailability } from "@/server/services/mistakes";
import { Badge, Card, EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { MISTAKE_STATUS } from "@/components/labels";
import { UzText } from "@/components/uz-text";
import { startMistakeReviewAction } from "../actions";

export const metadata: Metadata = { title: "Mistake Bank" };

export default async function MistakesPage() {
  const student = await requireStudent();
  const [mistakes, canPractise] = await Promise.all([listMistakes(db, student.id), practiceAvailability(db)]);
  const mode = student.languageMode;

  return (
    <div>
      <PageHeader
        title="Mistake Bank"
        subtitle="Each pattern collects every time it happened. Three correct answers in a row mark it as improving; six mark it as resolved."
      />
      {mistakes.length === 0 ? (
        <EmptyState title="No mistakes recorded yet">Wrong answers from the diagnostic and practice sessions, and errors the AI examiner finds in your writing, will appear here as reusable patterns.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {mistakes.map((m) => {
            const st = MISTAKE_STATUS[m.status];
            return (
              <li key={m.id}>
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-medium">{m.title}</h2>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        <Badge>{m.occurrenceCount}× total</Badge>
                        {m.skill && <Badge tone="blue">{m.skill.name}</Badge>}
                      </div>
                      <p className="mt-1 text-sm text-slate-700">{m.explanation}</p>
                      <UzText mode={mode}>{m.explanationUz}</UzText>
                      <p className="mt-1 text-xs text-slate-500">
                        First seen {m.firstSeenAt.toLocaleDateString("en-GB")} · last seen {m.lastSeenAt.toLocaleDateString("en-GB")}
                        {m.correctStreak > 0 && ` · ${m.correctStreak} correct in a row since`}
                      </p>
                    </div>
                    {canPractise(m) ? (
                      <form action={startMistakeReviewAction}>
                        <input type="hidden" name="patternKey" value={m.patternKey} />
                        <button type="submit" className={buttonClass("secondary")}>
                          Practise this
                        </button>
                      </form>
                    ) : (
                      (() => {
                        const fromWriting = m.occurrences.find((o) => o.writingSubmissionId);
                        if (fromWriting)
                          return (
                            <Link href={`/writing/${fromWriting.writingSubmissionId}`} className={buttonClass("secondary")}>
                              Revise in your writing
                            </Link>
                          );
                        return m.occurrences.some((o) => o.openTaskAttemptId) ? (
                          <Link href="/gym" className={buttonClass("secondary")}>
                            Practise in the Sentence Gym
                          </Link>
                        ) : null;
                      })()
                    )}
                  </div>
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer text-brand-700">Recent occurrences ({Math.min(5, m.occurrences.length)})</summary>
                    <ul className="mt-2 space-y-2">
                      {m.occurrences.map((o) => (
                        <li key={o.id} className="rounded-lg bg-slate-50 p-3">
                          <p>
                            <span className="text-xs font-medium uppercase text-rose-700">You wrote</span>
                            <br />
                            <span className="line-through decoration-rose-400">{o.originalText}</span>
                          </p>
                          <p className="mt-1">
                            <span className="text-xs font-medium uppercase text-emerald-700">Correct</span>
                            <br />
                            {o.correctedText}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </details>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
