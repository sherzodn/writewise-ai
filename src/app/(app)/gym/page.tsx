import type { Metadata } from "next";
import Link from "next/link";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { PHRASE_FUNCTIONS } from "@/content";
import { PageHeader, cn } from "@/components/ui";
import { OpenArea } from "@/components/open-area";

export const metadata: Metadata = { title: "Sentence Gym" };

export default async function GymPage({ searchParams }: PageProps<"/gym">) {
  const student = toStudentCtx(await requireStudent());
  const sp = await searchParams;
  const planItem = typeof sp.planItem === "string" ? sp.planItem : undefined;
  const focusParam = typeof sp.focus === "string" ? sp.focus : undefined;
  const focus = PHRASE_FUNCTIONS.find((f) => f.id === focusParam);

  return (
    <div>
      <PageHeader
        title="Sentence Gym"
        subtitle="Build your own sentences with target words, collocations and academic phrases. The AI marks each answer against a rubric; scores are computed by the app."
      />
      {focus && (
        <p className="mb-4 text-sm">
          Focus: <strong>{focus.label}</strong> ·{" "}
          <Link href="/gym" className={cn("text-brand-700 underline")}>
            Clear focus
          </Link>
        </p>
      )}
      <OpenArea student={student} area="gym" planItemParam={planItem} phraseFunction={focus?.id} />
    </div>
  );
}
