import type { Metadata } from "next";
import { requireStudent } from "@/server/auth/current";
import { Card, PageHeader } from "@/components/ui";
import { PreferencesForm } from "./preferences-form";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const student = await requireStudent();
  return (
    <div className="max-w-xl">
      <PageHeader title="Settings" subtitle="Your learning preferences" />
      <Card>
        <PreferencesForm languageMode={student.languageMode} dailyMinutes={student.dailyMinutes} />
      </Card>
    </div>
  );
}
