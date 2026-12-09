import type { Metadata } from "next";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { PageHeader } from "@/components/ui";
import { OpenArea } from "@/components/open-area";

export const metadata: Metadata = { title: "Paragraph Lab" };

export default async function ParagraphLabPage({ searchParams }: PageProps<"/paragraphs">) {
  const student = toStudentCtx(await requireStudent());
  const sp = await searchParams;
  const planItem = typeof sp.planItem === "string" ? sp.planItem : undefined;
  return (
    <div>
      <PageHeader
        title="Paragraph Lab"
        subtitle="Write one developed paragraph at a time. Use the guided mode to build it step by step (topic sentence, explanation, example), or write freely. Any coherent structure is accepted."
      />
      <OpenArea student={student} area="lab" planItemParam={planItem} />
    </div>
  );
}
