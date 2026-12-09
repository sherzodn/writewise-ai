import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { getSessionView } from "@/server/services/practice";
import { ServiceError } from "@/server/services/types";
import { ExerciseRunner } from "@/components/exercise-runner";
import { Card, PageHeader, buttonClass } from "@/components/ui";

export const metadata: Metadata = { title: "Practice session" };

export default async function SessionPage({ params }: PageProps<"/practice/[sessionId]">) {
  const { sessionId } = await params;
  const student = toStudentCtx(await requireStudent());
  const view = await getSessionView(db, student, sessionId).catch((e) => {
    if (e instanceof ServiceError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  if (view.kind === "DIAGNOSTIC") redirect("/diagnostic");
  if (view.kind === "CHECKPOINT") redirect("/checkpoint");

  return (
    <div>
      <PageHeader title={view.title} subtitle="Answer each item, read the explanation, then continue." />
      <ExerciseRunner
        key={view.id}
        view={view}
        mode={student.languageMode}
        finished={
          <Card>
            <p className="font-medium">Session complete</p>
            <p className="mt-1 text-sm text-slate-600">
              Your answers are saved. Wrong answers were added to your Mistake Bank so they come back for targeted review.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/" className={buttonClass("primary")}>Back to today&apos;s plan</Link>
              <Link href="/mistakes" className={buttonClass("secondary")}>Mistake Bank</Link>
            </div>
          </Card>
        }
      />
    </div>
  );
}
