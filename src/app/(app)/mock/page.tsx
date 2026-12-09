import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { listMockExams } from "@/server/services/mock-exam";
import { Badge, Card, PageHeader, buttonClass } from "@/components/ui";
import { formatBand } from "@/components/labels";
import { UzText } from "@/components/uz-text";
import { startMockExamAction } from "../actions";

export const metadata: Metadata = { title: "Mock exam" };

export default async function MockPage({ searchParams }: PageProps<"/mock">) {
  const student = toStudentCtx(await requireStudent());
  const sp = await searchParams;
  const planItemId = typeof sp.planItem === "string" ? sp.planItem : "";
  const mocks = await listMockExams(db, student.id);
  const open = mocks.find((m) => m.status === "IN_PROGRESS");

  return (
    <div className="space-y-6">
      <PageHeader title="Mock exam" subtitle="IELTS Academic Writing: Task 1 and Task 2 in 60 minutes" />

      <Card className="space-y-3">
        {open ? (
          <>
            <p className="font-medium">You have a mock exam in progress</p>
            <p className="text-sm text-slate-600">The clock kept running while you were away.</p>
            <Link href={`/mock/${open.id}`} className={buttonClass("primary")}>Continue the mock exam</Link>
          </>
        ) : (
          <>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
              <li>One 60-minute window for both tasks. Spend about 20 minutes on Task 1 (150+ words) and 40 minutes on Task 2 (250+ words).</li>
              <li>The timer cannot be paused, and it keeps running if you leave the page. Your drafts are saved in this browser.</li>
              <li>At 00:00 both tasks are submitted as they are. Afterwards, each task gets an estimated band on the four criteria.</li>
            </ul>
            <UzText mode={student.languageMode}>
              Ikkala topshiriq uchun bitta 60 daqiqalik vaqt. Taymerni to&apos;xtatib bo&apos;lmaydi; 00:00 da javoblar avtomatik yuboriladi.
            </UzText>
            <form action={startMockExamAction}>
              <input type="hidden" name="planItemId" value={planItemId} />
              <button type="submit" className={buttonClass("primary")}>Start the 60-minute mock exam</button>
            </form>
          </>
        )}
      </Card>

      <section aria-labelledby="mock-history">
        <h2 id="mock-history" className="mb-3 text-lg font-semibold">Your mock exams</h2>
        {mocks.filter((m) => m.status === "SUBMITTED").length === 0 ? (
          <p className="text-sm text-slate-600">No mock exams yet.</p>
        ) : (
          <ul className="space-y-2">
            {mocks
              .filter((m) => m.status === "SUBMITTED")
              .map((m) => (
                <li key={m.id}>
                  <Card className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span>{m.submittedAt?.toLocaleDateString("en-GB")}</span>
                      {m.checkpointNumber && <Badge tone="blue">Checkpoint {m.checkpointNumber}</Badge>}
                      {m.overtimeSec > 60 && <Badge tone="amber">+{Math.round(m.overtimeSec / 60)} min over time</Badge>}
                      <span className="text-slate-600">
                        {m.estimatedBand !== null
                          ? `Estimated writing band ~${formatBand(m.estimatedBand)}`
                          : `Task 1 ${m.task1Band !== null ? `~${formatBand(m.task1Band)}` : "not evaluated"} · Task 2 ${m.task2Band !== null ? `~${formatBand(m.task2Band)}` : "not evaluated"}`}
                      </span>
                    </div>
                    <Link href={`/mock/${m.id}`} className="text-sm text-brand-700 underline">Open</Link>
                  </Card>
                </li>
              ))}
          </ul>
        )}
      </section>
    </div>
  );
}
