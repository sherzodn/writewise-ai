import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { toStudentCtx } from "@/server/services/profile";
import { PHRASE_FUNCTIONS } from "@/content";
import { Badge, Card, PageHeader, cn } from "@/components/ui";
import { UzText } from "@/components/uz-text";

export const metadata: Metadata = { title: "Phrase library" };

const FILTERS = [
  { id: "all", label: "All" },
  { id: "TASK1", label: "Task 1" },
  { id: "TASK2", label: "Task 2" },
] as const;

export default async function PhrasesPage({ searchParams }: PageProps<"/phrases">) {
  const student = toStudentCtx(await requireStudent());
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.id === sp.task)?.id ?? "all";
  const [phrases, practiceFns] = await Promise.all([
    db.phrase.findMany({ orderBy: { sortOrder: "asc" } }),
    db.openTask.findMany({ where: { phraseFunction: { not: null } }, distinct: ["phraseFunction"], select: { phraseFunction: true } }),
  ]);
  const practicable = new Set(practiceFns.map((p) => p.phraseFunction));
  const functions = PHRASE_FUNCTIONS.filter((f) => filter === "all" || f.taskType === filter || f.taskType === "BOTH");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Phrase library"
        subtitle="Academic phrases grouped by what they do. Learn the pattern, not a memorised sentence, and use each phrase only where it fits your idea."
      />
      <nav aria-label="Filter by task" className="flex gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.id}
            href={f.id === "all" ? "/phrases" : `/phrases?task=${f.id}`}
            aria-current={filter === f.id ? "page" : undefined}
            className={cn(
              "rounded-full px-3 py-1 text-sm ring-1",
              filter === f.id ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50",
            )}
          >
            {f.label}
          </Link>
        ))}
      </nav>

      {functions.map((fn) => {
        const items = phrases.filter((p) => p.function === fn.id);
        return (
          <section key={fn.id} aria-labelledby={`fn-${fn.id}`} className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id={`fn-${fn.id}`} className="text-lg font-semibold">
                  {fn.label} <Badge>{fn.taskType === "BOTH" ? "Task 1 & 2" : fn.taskType === "TASK1" ? "Task 1" : "Task 2"}</Badge>
                </h2>
                <p className="text-sm text-slate-600">{fn.hint}</p>
                <UzText mode={student.languageMode}>{fn.labelUz}</UzText>
              </div>
              {practicable.has(fn.id) && (
                <Link href={`/gym?focus=${fn.id}`} className="text-sm font-medium text-brand-700 underline">
                  Practise in the Sentence Gym
                </Link>
              )}
            </div>
            <ul className="grid gap-3 md:grid-cols-2">
              {items.map((p) => (
                <li key={p.id}>
                  <Card className="h-full space-y-2">
                    <p className="font-medium">{p.phrase}</p>
                    <p className="text-xs text-slate-500">{p.pattern}</p>
                    <p className="text-sm italic">{p.example}</p>
                    <UzText mode={student.languageMode}>{p.uzbek}</UzText>
                    <p className="text-sm text-slate-600">{p.note}</p>
                    <p className="text-sm text-rose-800">
                      <span className="font-medium">Avoid:</span> {p.commonErrors.join("; ")}
                    </p>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
