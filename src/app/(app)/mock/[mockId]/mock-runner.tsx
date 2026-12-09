"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { MockPromptDTO } from "@/server/services/mock-exam";
import { Alert, Badge, Button, Card, cn } from "@/components/ui";
import { Task1VisualView } from "@/components/task1-visual";
import { countWordsClient } from "@/components/writing-editor";
import { submitMockExamAction } from "../../actions";

type Task = "TASK1" | "TASK2";
const MIN_EARLY = 20;

const fmt = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * One 60-minute window for both tasks, as in the exam. The server owns the deadline (the clock is
 * corrected for skew); drafts are kept in localStorage; at 00:00 both tasks are submitted as they are.
 */
export function MockRunner({
  mockId,
  deadlineAt,
  serverNow,
  task1,
  task2,
}: {
  mockId: string;
  deadlineAt: string;
  serverNow: string;
  task1: MockPromptDTO;
  task2: MockPromptDTO;
}) {
  const router = useRouter();
  const key = `mock-draft:${mockId}`;
  // Server clock minus browser clock, measured once on load.
  const [skew] = useState(() => Date.parse(serverNow) - Date.now());
  const deadline = Date.parse(deadlineAt);
  const [tab, setTab] = useState<Task>("TASK1");
  const [texts, setTexts] = useState<Record<Task, string>>({ TASK1: "", TASK2: "" });
  const [spent, setSpent] = useState<Record<Task, number>>({ TASK1: 0, TASK2: 0 });
  const [remaining, setRemaining] = useState(() => (deadline - Date.parse(serverNow)) / 1000);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submitted = useRef(false);
  const loaded = useRef(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const d = JSON.parse(raw) as { texts?: Record<Task, string>; spent?: Record<Task, number> };
        // Restoring a saved draft after a reload (client-only storage).
        /* eslint-disable react-hooks/set-state-in-effect */
        if (d.texts) setTexts(d.texts);
        if (d.spent) setSpent(d.spent);
        /* eslint-enable react-hooks/set-state-in-effect */
      }
    } catch {
      // A broken draft is ignored.
    }
    loaded.current = true;
  }, [key]);

  useEffect(() => {
    if (loaded.current) localStorage.setItem(key, JSON.stringify({ texts, spent }));
  }, [key, texts, spent]);

  const submit = useCallback(
    (auto: boolean) => {
      if (submitted.current) return;
      submitted.current = true;
      setError(null);
      start(async () => {
        const res = await submitMockExamAction({
          mockId,
          task1: texts.TASK1,
          task2: texts.TASK2,
          task1Sec: Math.round(spent.TASK1),
          task2Sec: Math.round(spent.TASK2),
        });
        if (res.ok) {
          localStorage.removeItem(key);
          router.replace(`/mock/${mockId}?submitted=1`);
          router.refresh();
        } else {
          submitted.current = false;
          setError(auto ? `Time is up, but the exam could not be submitted: ${res.error}` : res.error);
        }
      });
    },
    [key, mockId, router, spent, texts],
  );

  useEffect(() => {
    const id = setInterval(() => {
      const left = (deadline - (Date.now() + skew)) / 1000;
      setRemaining(left);
      setSpent((s) => ({ ...s, [tab]: s[tab] + 1 }));
      if (left <= 0) submit(true);
    }, 1000);
    return () => clearInterval(id);
  }, [deadline, skew, submit, tab]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!submitted.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const prompt = tab === "TASK1" ? task1 : task2;
  const words = { TASK1: countWordsClient(texts.TASK1), TASK2: countWordsClient(texts.TASK2) };
  const canSubmitEarly = words.TASK1 >= MIN_EARLY && words.TASK2 >= MIN_EARLY;
  const minuteMark = Math.ceil(remaining / 60);

  return (
    <div className="space-y-4">
      <Card className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 py-3">
        <div role="tablist" aria-label="Tasks" className="flex gap-2">
          {(["TASK1", "TASK2"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              type="button"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm",
                tab === t ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200",
              )}
            >
              {t === "TASK1" ? "Task 1" : "Task 2"} · {words[t]} words
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-slate-600">Time left</span>
          <span
            data-testid="mock-timer"
            className={cn("font-mono text-xl tabular-nums", remaining < 300 ? "text-rose-700" : "text-slate-900")}
          >
            {fmt(remaining)}
          </span>
          {/* Announce only whole-minute milestones, not every second. */}
          <span className="sr-only" aria-live="polite">
            {[10, 5, 1].includes(minuteMark) ? `${minuteMark} minute(s) left` : ""}
          </span>
        </div>
      </Card>

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="blue">{tab === "TASK1" ? "Task 1" : "Task 2"}</Badge>
          <span className="text-sm text-slate-600">
            Suggested: about {prompt.suggestedMinutes} minutes · at least {prompt.minWords} words
          </span>
        </div>
        <p className="font-medium" data-testid="mock-prompt">{prompt.prompt}</p>
        <p className="text-sm text-slate-600">{prompt.instructions}</p>
        {prompt.visual && <Task1VisualView visual={prompt.visual} />}
      </Card>

      <Card className="space-y-2">
        <label htmlFor={`mock-${tab}`} className="block text-sm font-medium">
          Your answer ({tab === "TASK1" ? "Task 1" : "Task 2"})
        </label>
        <textarea
          id={`mock-${tab}`}
          value={texts[tab]}
          onChange={(e) => setTexts((t) => ({ ...t, [tab]: e.target.value }))}
          rows={16}
          maxLength={8000}
          spellCheck={false}
          autoComplete="off"
          disabled={pending}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 leading-relaxed"
        />
        <p className={cn("text-sm", words[tab] < prompt.minWords ? "text-amber-700" : "text-slate-600")}>
          {words[tab]} words{words[tab] < prompt.minWords ? ` (below the ${prompt.minWords}-word minimum)` : ""}
        </p>
      </Card>

      <Card className="space-y-2">
        {!confirming ? (
          <Button type="button" onClick={() => setConfirming(true)} disabled={!canSubmitEarly || pending}>
            Submit both tasks
          </Button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">Submit now? You cannot change your answers afterwards.</span>
            <Button type="button" onClick={() => submit(false)} disabled={pending} aria-busy={pending}>
              {pending ? "Submitting…" : "Yes, submit"}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setConfirming(false)} disabled={pending}>
              Keep writing
            </Button>
          </div>
        )}
        {!canSubmitEarly && <p className="text-xs text-slate-500">Write at least {MIN_EARLY} words in each task to submit early. At 00:00 both are submitted automatically.</p>}
        {error && <Alert tone="error">{error}</Alert>}
      </Card>
    </div>
  );
}
