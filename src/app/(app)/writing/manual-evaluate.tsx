"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button } from "@/components/ui";
import { ManualAiPanel } from "@/components/manual-ai-panel";
import { evaluateSubmissionAction, evaluationManualPromptAction } from "../actions";

/** Manual mode: evaluate a submission through the student's own Claude chat. */
export function ManualEvaluate({ submissionId }: { submissionId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [prompt, setPrompt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (prompt === null) {
    return (
      <div className="space-y-2">
        <Button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const res = await evaluationManualPromptAction(submissionId);
              if (res.ok) setPrompt(res.data);
              else setError(res.error);
            })
          }
        >
          {pending ? "Preparing…" : "Prepare the prompt for Claude"}
        </Button>
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    );
  }

  return (
    <ManualAiPanel
      prompt={prompt}
      pending={pending}
      error={error}
      submitLabel="Check Claude's evaluation"
      onSubmit={(reply) =>
        start(async () => {
          setError(null);
          const res = await evaluateSubmissionAction(submissionId, reply);
          if (!res.ok) setError(res.error);
          else router.refresh();
        })
      }
    />
  );
}
