import type { Metadata } from "next";
import { db } from "@/server/db";
import { requireStudent } from "@/server/auth/current";
import { getSkillProfile } from "@/server/services/skills";
import { Badge, Card, PageHeader, buttonClass } from "@/components/ui";
import { MASTERY_LABEL } from "@/components/labels";
import { startSkillPracticeAction } from "../actions";

export const metadata: Metadata = { title: "Practice" };

export default async function PracticePage() {
  const student = await requireStudent();
  const profile = await getSkillProfile(db, student.id);
  const practicable = profile.filter((p) => p.skill.practiceEnabled && p.skill.category !== "VOCABULARY");

  return (
    <div>
      <PageHeader title="Practice" subtitle="Choose a skill for a focused session. Your daily plan already picks the highest-priority ones." />
      <ul className="grid gap-3 sm:grid-cols-2">
        {practicable.map((p) => {
          const m = MASTERY_LABEL[p.masteryState];
          return (
            <li key={p.skill.id}>
              <Card className="flex h-full flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-medium">{p.skill.name}</h2>
                    <Badge tone={m.tone}>{m.label}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{p.skill.description}</p>
                </div>
                <form action={startSkillPracticeAction}>
                  <input type="hidden" name="skillCode" value={p.skill.code} />
                  <button type="submit" className={buttonClass("secondary", "w-full")}>
                    Practise {p.skill.name.toLowerCase()}
                  </button>
                </form>
              </Card>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
