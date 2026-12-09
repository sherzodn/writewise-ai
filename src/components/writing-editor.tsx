"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Alert, Button, Card } from "@/components/ui";
import type { Task1Visual } from "@/domain/task1-visual";
import { Task1VisualView } from "@/components/task1-visual";

export interface WritingPromptView {
  text: string;
  instructions: string;
  minWords: number;
  timeMinutes: number;
  taskType?: "TASK1" | "TASK2";
  visual?: Task1Visual | null;
}

export function countWordsClient(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;
}

/**
 * Timed writing editor. The draft is kept in localStorage so a refresh or a network error never
 * loses the student's text; it is cleared only after the server confirms the submission.
 */
export function WritingEditor({
  prompt,
  draftKey,
  submitLabel,
  minWordsToSubmit,
  onSubmit,
}: {
  prompt: WritingPromptView;
  draftKey: string;
  submitLabel: string;
  minWordsToSubmit: number;
  onSubmit: (text: string, timeSpentSec: number) => Promise<string | null>;
}) {
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const started = useRef(0);

  useEffect(() => {
    // Restore a saved draft after mount (localStorage is browser-only).
    const saved = window.localStorage.getItem(draftKey);
    if (saved) setText(saved); // eslint-disable-line react-hooks/set-state-in-effect
    setLoaded(true);
    started.current = Date.now();
    const t = window.setInterval(() => setElapsed(Math.floor((Date.now() - started.current) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [draftKey]);

  useEffect(() => {
    if (loaded) window.localStorage.setItem(draftKey, text);
  }, [text, loaded, draftKey]);

  const words = countWordsClient(text);
  const limit = prompt.timeMinutes * 60;
  const remaining = limit - elapsed;
  const fmt = (s: number) => `${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, "0")}`;

  function submit() {
    setError(null);
    startTransition(async () => {
      const err = await onSubmit(text, elapsed);
      if (err) setError(err);
      else window.localStorage.removeItem(draftKey);
    });
  }

  return (
    <Card className="space-y-4">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          IELTS Academic Writing {prompt.taskType === "TASK1" ? "Task 1" : "Task 2"}
        </p>
        <p className="mt-2 text-lg">{prompt.text}</p>
        <p className="mt-2 text-sm text-slate-600">{prompt.instructions}</p>
      </div>
      {prompt.visual && <Task1VisualView visual={prompt.visual} />}
      <div>
        <label htmlFor="essay" className="sr-only">
          Your response
        </label>
        <textarea
          id="essay"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={16}
          maxLength={8000}
          spellCheck={false}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 leading-relaxed"
          placeholder="Write your response here…"
          disabled={pending}
        />
        <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm text-slate-600" aria-live="polite">
          <span>
            {words} words {words < prompt.minWords && `(target ${prompt.minWords}+)`}
          </span>
          <span className={remaining < 0 ? "text-rose-700" : undefined}>
            {remaining >= 0 ? `${fmt(remaining)} left` : `${fmt(remaining)} over the suggested time`}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-500">Spell-check is off, as in the exam. Your draft is saved on this device as you type.</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex justify-end">
        <Button onClick={submit} disabled={pending || words < minWordsToSubmit}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </Card>
  );
}
