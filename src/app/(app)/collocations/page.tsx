import type { Metadata } from "next";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { countCollocations, getCollocationQueue } from "@/server/services/collocations";
import { getPlanItemForStudent } from "@/server/services/plan";
import { PageHeader } from "@/components/ui";
import { CollocationReviewer } from "./collocation-reviewer";

export const metadata: Metadata = { title: "Collocations" };

export default async function CollocationsPage({ searchParams }: PageProps<"/collocations">) {
  const student = toStudentCtx(await requireStudent());
  const sp = await searchParams;
  const planItemParam = typeof sp.planItem === "string" ? sp.planItem : undefined;
  const [queue, counts, planItem] = await Promise.all([
    getCollocationQueue(db, student),
    countCollocations(db, student.id),
    planItemParam ? getPlanItemForStudent(db, student.id, planItemParam) : null,
  ]);
  return (
    <div>
      <PageHeader
        title="Collocation review"
        subtitle={`Recall the word that naturally goes with the others. ${counts.due} due · ${counts.learned} started · ${counts.newAvailable} not yet introduced`}
      />
      <CollocationReviewer
        cards={queue}
        mode={student.languageMode}
        planItemId={planItem?.activity === "COLLOCATION_SRS" && planItem.status !== "DONE" ? planItem.id : undefined}
      />
    </div>
  );
}
