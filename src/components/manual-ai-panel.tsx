"use client";

import { useId, useRef, useState } from "react";
import { Alert, Button } from "@/components/ui";

/**
 * Manual AI mode (no API key on the server): the student copies one prompt into their own Claude
 * chat and pastes the reply back. The app validates the reply exactly like an API reply.
 */
export function ManualAiPanel({
  prompt,
  pending,
  error,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  prompt: string;
  pending: boolean;
  error: string | null;
  submitLabel: string;
  onSubmit: (reply: string) => void;
  onCancel?: () => void;
}) {
  const id = useId();
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const [reply, setReply] = useState("");
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
    } catch {
      // Clipboard blocked (e.g. insecure origin): select the text so Ctrl+C works.
      promptRef.current?.select();
    }
  }

  return (
    <div className="space-y-4 rounded-lg bg-slate-50 p-4 ring-1 ring-slate-200" data-testid="manual-ai-panel">
      <div className="space-y-2">
        <label htmlFor={`${id}-prompt`} className="block text-sm font-medium">
          1. Copy this prompt and paste it into a new chat in your own Claude
        </label>
        <textarea
          ref={promptRef}
          id={`${id}-prompt`}
          readOnly
          value={prompt}
          rows={5}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
          onFocus={(e) => e.currentTarget.select()}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={copy}>
            {copied ? "Copied ✓" : "Copy prompt"}
          </Button>
          <a href="https://claude.ai/new" target="_blank" rel="noopener noreferrer" className="text-sm text-brand-700 underline">
            Open Claude in a new tab
          </a>
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-reply`} className="block text-sm font-medium">
          2. Paste Claude&apos;s complete reply here
        </label>
        <textarea
          id={`${id}-reply`}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          rows={5}
          spellCheck={false}
          placeholder='{ "…": … }'
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" disabled={pending || reply.trim().length < 2} aria-busy={pending} onClick={() => onSubmit(reply)}>
            {pending ? "Checking…" : submitLabel}
          </Button>
          {onCancel && (
            <Button type="button" variant="secondary" disabled={pending} onClick={onCancel}>
              Change my answer
            </Button>
          )}
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <p className="text-xs text-slate-500">
        Manual mode: the app checks the reply (format, quotes from your text, rubric) before saving it. The result comes from your own
        Claude chat, so treat it as a self-checked estimate.
      </p>
    </div>
  );
}
