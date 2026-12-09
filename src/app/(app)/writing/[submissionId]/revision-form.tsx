"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button } from "@/components/ui";
import { REVISION_VERDICT_LABEL } from "@/components/labels";
import { ManualAiPanel } from "@/components/manual-ai-panel";
import { revisionManualPromptAction, submitRevisionAction } from "../../actions";

/** The student rewrites the flagged passage independently; the correction stays hidden until asked for. */
export function RevisionForm({
  feedbackId,
  original,
  corrected,
  manual = false,
}: {
  feedbackId: string;
  original: string;
  corrected: string | null;
  /** No API key: the revision is checked in the student's own Claude chat. */
  manual?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [text, setText] = useState(original);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ verdict: string; comment: string } | null>(null);
  const [manualPrompt, setManualPrompt] = useState<string | null>(null);

  function check(pastedReply?: string) {
    start(async () => {
      setError(null);
      if (manual && pastedReply === undefined) {
        const res = await revisionManualPromptAction({ feedbackId, revisedText: text });
        if (res.ok) setManualPrompt(res.data);
        else setError(res.error);
        return;
      }
      const res = await submitRevisionAction({ feedbackId, revisedText: text, pastedReply });
      if (!res.ok) setError(res.error);
      else {
        setManualPrompt(null);
        setResult(res.data);
        router.refresh();
      }
    });
  }

  return (
    <div className="mt-3 space-y-2">
      <label htmlFor={id} className="block text-sm font-medium">
        Your revision
      </label>
      <textarea
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        readOnly={manualPrompt !== null}
        rows={3}
        maxLength={1000}
        spellCheck={false}
        className="w-full rounded-lg border border-slate-300 p-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
      />
      {manualPrompt !== null ? (
        <ManualAiPanel
          prompt={manualPrompt}
          pending={pending}
          error={error}
          submitLabel="Check Claude's reply"
          onSubmit={(reply) => check(reply)}
          onCancel={() => {
            setManualPrompt(null);
            setError(null);
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" disabled={pending || text.trim().length < 3} onClick={() => check()}>
            {pending ? (manual ? "Preparing…" : "Checking…") : manual ? "Prepare the prompt for Claude" : "Check my revision"}
          </Button>
        </div>
      )}
      <div aria-live="polite">
        {result && (
          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <Badge tone={REVISION_VERDICT_LABEL[result.verdict]?.tone ?? "amber"}>{REVISION_VERDICT_LABEL[result.verdict]?.label ?? result.verdict}</Badge>
            <p className="mt-1">{result.comment}</p>
          </div>
        )}
        {error && manualPrompt === null && <Alert tone="error">{error}</Alert>}
      </div>
      {corrected && (
        <details className="text-sm">
          <summary className="cursor-pointer text-brand-700">Show the suggested correction</summary>
          <p className="mt-1 rounded-lg bg-emerald-50 p-2">{corrected}</p>
        </details>
      )}
    </div>
  );
}
