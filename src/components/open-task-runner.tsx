"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { OpenResultDTO, OpenTaskDTO } from "@/server/services/open-production";
import { openManualPromptAction, submitOpenAttemptAction } from "@/app/(app)/actions";
import { ManualAiPanel } from "@/components/manual-ai-panel";
import { Alert, Badge, Button, Card } from "@/components/ui";
import { UzText, type LanguageMode } from "@/components/uz-text";
import { OPEN_KIND_LABEL, OPEN_VERDICT_LABEL, RATING_LABEL, FEEDBACK_CATEGORY_LABEL } from "@/components/labels";

const countWords = (t: string) => {
  const s = t.trim();
  return s ? s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;
};

/** PEEL is a scaffold, not a rule: the guided mode simply joins the parts into one paragraph. */
const SCAFFOLD = [
  { id: "topic", label: "Topic sentence", hint: "State the main idea of the paragraph and link it to the question." },
  { id: "explain", label: "Explanation", hint: "Explain why or how the idea is true." },
  { id: "example", label: "Example or evidence", hint: "Give one specific, relevant example." },
  { id: "link", label: "Link / concluding sentence (optional)", hint: "Show how the example supports your point." },
] as const;

export function OpenTaskRunner({
  task: latest,
  mode,
  planItemId,
  manual = false,
}: {
  task: OpenTaskDTO;
  mode: LanguageMode;
  planItemId?: string;
  /** No API key: mark through the student's own Claude chat (copy and paste). */
  manual?: boolean;
}) {
  const router = useRouter();
  // The server re-renders after each answer (and may already pick the next task); keep showing the
  // answered task and its result until the student asks for the next one.
  const [task, setTask] = useState(latest);
  const isParagraph = task.kind === "PARAGRAPH";
  const [guided, setGuided] = useState(isParagraph);
  const [free, setFree] = useState("");
  const [parts, setParts] = useState<Record<string, string>>({});
  const [result, setResult] = useState<OpenResultDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Manual mode: the prompt for this exact answer; while it is shown the answer is locked.
  const [manualPrompt, setManualPrompt] = useState<string | null>(null);
  const locked = manualPrompt !== null;

  function load(next: OpenTaskDTO) {
    setTask(next);
    setGuided(next.kind === "PARAGRAPH");
    setFree("");
    setParts({});
    setResult(null);
    setError(null);
    setManualPrompt(null);
  }
  if (!result && latest.id !== task.id) load(latest);

  function nextTask() {
    if (latest.id !== task.id) load(latest);
    else {
      load(latest);
      router.refresh();
    }
  }

  const text = useMemo(
    () => (guided ? SCAFFOLD.map((p) => (parts[p.id] ?? "").trim()).filter(Boolean).join(" ") : free.trim()),
    [guided, parts, free],
  );
  const words = countWords(text);

  function submit() {
    if (!text || pending) return;
    setError(null);
    startTransition(async () => {
      if (manual) {
        const res = await openManualPromptAction({ taskId: task.id, response: text, planItemId });
        if (res.ok) setManualPrompt(res.data);
        else setError(res.error);
        return;
      }
      const res = await submitOpenAttemptAction({ taskId: task.id, response: text, planItemId });
      if (res.ok) setResult(res.data);
      else setError(res.error);
    });
  }

  function submitPasted(reply: string) {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const res = await submitOpenAttemptAction({ taskId: task.id, response: text, planItemId, pastedReply: reply });
      if (res.ok) {
        setManualPrompt(null);
        setResult(res.data);
      } else setError(res.error);
    });
  }

  function switchMode(toGuided: boolean) {
    // Carry the text across so nothing typed is lost.
    if (toGuided && !guided) setParts({ topic: free });
    if (!toGuided && guided) setFree(text);
    setGuided(toGuided);
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="blue">{OPEN_KIND_LABEL[task.kind]}</Badge>
          <Badge>{task.skillName}</Badge>
          <Badge>Level {task.difficulty}</Badge>
          <span className="text-xs text-slate-500">≈ {Math.round(task.estimatedSeconds / 60)} min</span>
        </div>
        <div>
          <p className="text-sm text-slate-500">Goal: {task.objective}</p>
          <p className="mt-2 font-medium">{task.instructions}</p>
          {task.instructionsUz && <UzText mode={mode}>{task.instructionsUz}</UzText>}
        </div>
        <div className="rounded-lg bg-slate-50 p-4 ring-1 ring-slate-200">
          <p data-testid="open-task-prompt">{task.prompt}</p>
          {task.inputs.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-800">
              {task.inputs.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
          <span>
            {task.minWords}–{task.maxWords} words
          </span>
          {task.maxSentences === 1 && <span>One sentence</span>}
          {task.mustUse.length > 0 && <span>Must use: {task.mustUse.map((m) => `“${m}”`).join(", ")} (any correct form)</span>}
        </div>
        <details className="text-sm">
          <summary className="cursor-pointer text-brand-700">How this is marked</summary>
          <ul className="mt-2 space-y-1">
            {task.rubric.map((r) => (
              <li key={r.id}>
                <span className="font-medium">{r.label}:</span> <span className="text-slate-600">{r.description}</span>
              </li>
            ))}
          </ul>
        </details>
      </Card>

      {!result ? (
        <Card className="space-y-3">
          {isParagraph && (
            <div role="group" aria-label="Writing mode" className="flex gap-2">
              <Button type="button" variant={guided ? "primary" : "secondary"} onClick={() => switchMode(true)} aria-pressed={guided} disabled={locked}>
                Guided (step by step)
              </Button>
              <Button type="button" variant={!guided ? "primary" : "secondary"} onClick={() => switchMode(false)} aria-pressed={!guided} disabled={locked}>
                Free writing
              </Button>
            </div>
          )}
          {guided && isParagraph ? (
            SCAFFOLD.map((p) => (
              <div key={p.id}>
                <label htmlFor={`part-${p.id}`} className="block text-sm font-medium">
                  {p.label}
                </label>
                <p className="text-xs text-slate-500">{p.hint}</p>
                <textarea
                  id={`part-${p.id}`}
                  value={parts[p.id] ?? ""}
                  onChange={(e) => setParts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                  readOnly={locked}
                  rows={p.id === "topic" || p.id === "link" ? 2 : 3}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            ))
          ) : (
            <div>
              <label htmlFor="open-answer" className="block text-sm font-medium">
                Your answer
              </label>
              <textarea
                id="open-answer"
                value={free}
                onChange={(e) => setFree(e.target.value)}
                readOnly={locked}
                rows={isParagraph ? 9 : 3}
                maxLength={2000}
                spellCheck={false}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-sm ${words > task.maxWords ? "text-rose-700" : "text-slate-600"}`} aria-live="polite">
              {words} word(s)
            </span>
            {!locked && (
              <Button onClick={submit} disabled={!text || pending}>
                {pending ? (manual ? "Preparing…" : "Marking…") : manual ? "Prepare the prompt for Claude" : "Check my answer"}
              </Button>
            )}
          </div>
          {manualPrompt !== null ? (
            <ManualAiPanel
              prompt={manualPrompt}
              pending={pending}
              error={error}
              submitLabel="Check Claude's reply"
              onSubmit={submitPasted}
              onCancel={() => {
                setManualPrompt(null);
                setError(null);
              }}
            />
          ) : (
            error && <Alert tone="error">{error}</Alert>
          )}
        </Card>
      ) : (
        <OpenResult result={result} mode={mode} onNext={nextTask} />
      )}
    </div>
  );
}

function OpenResult({ result, mode, onNext }: { result: OpenResultDTO; mode: LanguageMode; onNext: () => void }) {
  const v = OPEN_VERDICT_LABEL[result.verdict];
  return (
    <Card className="space-y-4" aria-live="polite">
      <div className="flex flex-wrap items-center gap-3">
        <span data-testid="open-verdict">
          <Badge tone={v.tone}>{v.label}</Badge>
        </span>
        <span className="text-sm text-slate-600">Rubric score {Math.round(result.score * 100)}%</span>
      </div>
      {result.planItemDone && <Alert tone="success">Today&apos;s plan block is complete. You can keep practising or go back to today&apos;s plan.</Alert>}
      <div>
        <p>{result.feedback}</p>
        {result.feedbackUz && <UzText mode={mode}>{result.feedbackUz}</UzText>}
      </div>
      <ul className="space-y-2 text-sm">
        {result.ratings.map((r) => (
          <li key={r.id} className="flex flex-wrap items-start gap-2">
            <Badge tone={RATING_LABEL[r.rating].tone}>{RATING_LABEL[r.rating].label}</Badge>
            <span>
              <span className="font-medium">{r.label}.</span> <span className="text-slate-600">{r.comment}</span>
            </span>
          </li>
        ))}
      </ul>
      {result.errors.length > 0 && (
        <section aria-labelledby="open-errors">
          <h3 id="open-errors" className="mb-2 font-medium">
            Corrections (added to your Mistake Bank)
          </h3>
          <ul className="space-y-3 text-sm">
            {result.errors.map((e, i) => (
              <li key={i} className="rounded-lg bg-rose-50 p-3 ring-1 ring-rose-100">
                <Badge tone="rose">{FEEDBACK_CATEGORY_LABEL[e.category]?.label ?? e.category}</Badge>
                <p className="mt-2">
                  <span className="underline decoration-rose-500 decoration-wavy">{e.original}</span>
                </p>
                <p className="mt-1 text-slate-700">{e.explanation}</p>
                {e.explanationUz && <UzText mode={mode}>{e.explanationUz}</UzText>}
                <details className="mt-1">
                  <summary className="cursor-pointer text-brand-700">Try to correct it yourself first, then show the correction</summary>
                  <p className="mt-1">
                    → <strong>{e.corrected}</strong>
                  </p>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
      {result.improvedVersion && (
        <details className="text-sm">
          <summary className="cursor-pointer text-brand-700">Show your answer, improved</summary>
          <p className="mt-2 rounded-lg bg-emerald-50 p-3 ring-1 ring-emerald-100">{result.improvedVersion}</p>
        </details>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer text-brand-700">See a model answer</summary>
        <p className="mt-2 text-slate-600">One good answer (not the only correct one):</p>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {result.modelAnswers.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        {result.acceptableVariations.length > 0 && <p className="mt-2 text-slate-600">Also fine: {result.acceptableVariations.join("; ")}</p>}
      </details>
      <Button onClick={onNext}>Next task</Button>
    </Card>
  );
}
