import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { getDiagnosticPrompt, getLatestDiagnostic, type DiagnosticSkillResult } from "@/server/services/diagnostic";
import { getSessionView } from "@/server/services/practice";
import { ExerciseRunner } from "@/components/exercise-runner";
import { Alert, Badge, Card, PageHeader, buttonClass } from "@/components/ui";
import { MASTERY_LABEL } from "@/components/labels";
import { UzText } from "@/components/uz-text";
import { startDiagnosticAction } from "../actions";
import { DiagnosticWriting } from "./diagnostic-writing";

export const metadata: Metadata = { title: "Diagnostic" };

export default async function DiagnosticPage() {
  const student = toStudentCtx(await requireStudent());
  const latest = await getLatestDiagnostic(db, student.id);
  const mode = student.languageMode;

  if (!latest) {
    const count = await db.exercise.count({ where: { isDiagnostic: true } });
    return (
      <div className="space-y-4">
        <PageHeader title="Diagnostic assessment" subtitle="About 60 minutes · can be paused and resumed" />
        <Card className="space-y-3">
          <p>
            Part 1 has <strong>{count} short questions</strong> on grammar, vocabulary, collocations and sentence construction. Part 2 is a{" "}
            <strong>Task 2 essay</strong> (40 minutes recommended).
          </p>
          <p className="text-sm text-slate-600">
            Answers are not shown during the test, so the result reflects what you can do now. The results are provisional estimates
            based on a small number of questions, not IELTS bands.
          </p>
          <UzText mode={mode}>
            Test davomida javoblar ko&apos;rsatilmaydi. Natijalar — taxminiy baholash, rasmiy IELTS balli emas.
          </UzText>
          <form action={startDiagnosticAction}>
            <button type="submit" className={buttonClass("primary")}>
              Start diagnostic
            </button>
          </form>
        </Card>
      </div>
    );
  }

  if (latest.status === "COMPLETED") {
    const summary = latest.resultSummary as { skills: DiagnosticSkillResult[] } | null;
    return (
      <div className="space-y-4">
        <PageHeader title="Diagnostic results" subtitle={`Completed ${latest.completedAt?.toLocaleDateString("en-GB")}`} />
        <Alert tone="info">
          These are provisional starting estimates from a few questions per skill. They will become more reliable as you practise.
          Your writing sample is saved. Open it from the <Link href="/writing" className="underline">Writing</Link> page and ask the AI
          examiner for an estimate on the four IELTS criteria. Until it is evaluated, the IELTS criteria stay &quot;Not assessed&quot;.
        </Alert>
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Skill</th>
                <th scope="col" className="px-4 py-2 font-medium">Correct</th>
                <th scope="col" className="px-4 py-2 font-medium">Starting level</th>
              </tr>
            </thead>
            <tbody>
              {summary?.skills.map((s) => (
                <tr key={s.skillCode} className="border-t border-slate-100">
                  <td className="px-4 py-2">{s.skillName}</td>
                  <td className="px-4 py-2">
                    {s.correct} / {s.total}
                  </td>
                  <td className="px-4 py-2">
                    <Badge tone={MASTERY_LABEL[s.masteryState].tone}>{MASTERY_LABEL[s.masteryState].label}</Badge>
                    {s.provisional && <span className="ml-2 text-xs text-slate-500">provisional</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Link href="/" className={buttonClass("primary")}>
          Go to today&apos;s plan
        </Link>
      </div>
    );
  }

  const [view, prompt] = await Promise.all([getSessionView(db, student, latest.studySessionId), getDiagnosticPrompt(db)]);
  return (
    <div>
      <PageHeader title="Diagnostic assessment" subtitle="Part 1: questions · Part 2: writing" />
      <ExerciseRunner
        view={view}
        mode={mode}
        hideFeedback
        finished={
          <DiagnosticWriting
            assessmentId={latest.id}
            prompt={{ text: prompt.prompt, instructions: prompt.instructions, minWords: prompt.minWords, timeMinutes: prompt.timeMinutes }}
          />
        }
      />
    </div>
  );
}
