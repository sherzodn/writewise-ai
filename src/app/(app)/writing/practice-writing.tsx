"use client";

import { useRouter } from "next/navigation";
import { WritingEditor, type WritingPromptView } from "@/components/writing-editor";
import { submitWritingAction } from "../actions";

export function PracticeWriting({ promptId, planItemId, prompt }: { promptId: string; planItemId?: string; prompt: WritingPromptView }) {
  const router = useRouter();
  return (
    <WritingEditor
      prompt={prompt}
      draftKey={`writing-${promptId}`}
      submitLabel="Submit writing"
      minWordsToSubmit={20}
      onSubmit={async (text, timeSpentSec) => {
        const res = await submitWritingAction({ promptId, response: text, timeSpentSec, planItemId });
        if (!res.ok) return res.error;
        router.push(`/writing?saved=${res.data.wordCount}`);
        return null;
      }}
    />
  );
}
