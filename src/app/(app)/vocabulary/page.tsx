import type { Metadata } from "next";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { countVocabulary, getReviewQueue } from "@/server/services/vocabulary";
import { getPlanItemForStudent } from "@/server/services/plan";
import { PageHeader } from "@/components/ui";
import { VocabReviewer } from "./vocab-reviewer";

export const metadata: Metadata = { title: "Vocabulary" };

export default async function VocabularyPage({ searchParams }: PageProps<"/vocabulary">) {
  const student = toStudentCtx(await requireStudent());
  const sp = await searchParams;
  const planItemParam = typeof sp.planItem === "string" ? sp.planItem : undefined;
  const [queue, counts, planItem] = await Promise.all([
    getReviewQueue(db, student),
    countVocabulary(db, student.id),
    planItemParam ? getPlanItemForStudent(db, student.id, planItemParam) : null,
  ]);
  return (
    <div>
      <PageHeader
        title="Vocabulary review"
        subtitle={`Type the word from its meaning (active recall). ${counts.due} due · ${counts.learned} started · ${counts.newAvailable} not yet introduced`}
      />
      <VocabReviewer
        cards={queue}
        mode={student.languageMode}
        planItemId={planItem?.activity === "VOCAB_SRS" && planItem.status !== "DONE" ? planItem.id : undefined}
      />
    </div>
  );
}
