"use client";

import { useRouter } from "next/navigation";
import { WritingEditor, type WritingPromptView } from "@/components/writing-editor";
import { Alert } from "@/components/ui";
import { completeDiagnosticAction } from "../actions";

export function DiagnosticWriting({ assessmentId, prompt }: { assessmentId: string; prompt: WritingPromptView }) {
  const router = useRouter();
  return (
    <div className="space-y-4">
      <Alert tone="success">Part 1 complete. Your answers are saved.</Alert>
      <h2 className="text-lg font-semibold">Part 2: Writing</h2>
      <WritingEditor
        prompt={prompt}
        draftKey={`diag-writing-${assessmentId}`}
        submitLabel="Finish diagnostic"
        minWordsToSubmit={50}
        onSubmit={async (text, timeSpentSec) => {
          const res = await completeDiagnosticAction({ assessmentId, writing: text, timeSpentSec });
          if (!res.ok) return res.error;
          router.refresh();
          return null;
        }}
      />
    </div>
  );
}
