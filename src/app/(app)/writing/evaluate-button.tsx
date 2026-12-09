"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button } from "@/components/ui";
import { evaluateSubmissionAction } from "../actions";

export function EvaluateButton({ submissionId, label = "Evaluate with AI examiner" }: { submissionId: string; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      <Button
        type="button"
        disabled={pending}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await evaluateSubmissionAction(submissionId);
            if (!res.ok) setError(res.error);
            else router.push(`/writing/${submissionId}`);
            router.refresh();
          })
        }
      >
        {pending ? "Evaluating…" : label}
      </Button>
      {pending && (
        <p role="status" className="text-sm text-slate-600">
          The examiner is reading your text against the four criteria. This usually takes under a minute.
        </p>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
