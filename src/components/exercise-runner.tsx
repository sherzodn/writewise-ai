"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import type { FeedbackDTO, SessionViewDTO } from "@/server/services/practice";
import { submitAnswerAction } from "@/app/(app)/actions";
import { Alert, Badge, Button, Card, Progress } from "@/components/ui";
import { UzText, type LanguageMode } from "@/components/uz-text";

interface Props {
  view: SessionViewDTO;
  mode: LanguageMode;
  /** Diagnostic mode: record answers without revealing feedback (keeps the baseline honest). */
  hideFeedback?: boolean;
  /** Rendered once every item has been answered. */
  finished: ReactNode;
}

export function ExerciseRunner({ view, mode, hideFeedback = false, finished }: Props) {
  const [feedback, setFeedback] = useState<Record<string, FeedbackDTO>>(() =>
    Object.fromEntries(view.items.filter((i) => i.feedback).map((i) => [i.exercise.id, i.feedback!])),
  );
  const [answeredIds, setAnsweredIds] = useState<Set<string>>(() => new Set(view.items.filter((i) => i.answered).map((i) => i.exercise.id)));
  const firstOpen = view.items.findIndex((i) => !i.answered);
  const [index, setIndex] = useState(firstOpen === -1 ? view.items.length : firstOpen);
  const [choice, setChoice] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const startedAt = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const answered = answeredIds.size;
  const total = view.items.length;
  const item = view.items[index];
  const current = item ? feedback[item.exercise.id] : undefined;

  useEffect(() => {
    startedAt.current = Date.now();
    headingRef.current?.focus();
  }, [index]);

  if (!item) {
    return (
      <div className="space-y-4">
        <Progress value={answered} max={total} label="Session progress" />
        {finished}
      </div>
    );
  }

  const ex = item.exercise;
  const canSubmit = ex.type === "MULTIPLE_CHOICE" ? choice !== null : text.trim().length > 0;

  function submit() {
    if (!canSubmit || pending) return;
    setError(null);
    const response = ex.type === "MULTIPLE_CHOICE" ? { choiceIndex: choice! } : { text };
    startTransition(async () => {
      const res = await submitAnswerAction({
        sessionId: view.id,
        exerciseId: ex.id,
        response,
        timeSpentMs: Math.min(3_600_000, Date.now() - startedAt.current),
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setAnsweredIds((prev) => new Set(prev).add(ex.id));
      const fb = res.data.feedback;
      if (fb && !hideFeedback) setFeedback((f) => ({ ...f, [ex.id]: fb }));
      else next();
    });
  }

  function next() {
    setChoice(null);
    setText("");
    setIndex((i) => i + 1);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Progress value={answered} max={total} label="Session progress" />
        <span className="shrink-0 text-sm text-slate-600">
          {Math.min(index + 1, total)} / {total}
        </span>
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <Badge tone="blue">{ex.skillName}</Badge>
          <Badge>{ex.cefr}</Badge>
        </div>
        <h2 ref={headingRef} tabIndex={-1} className="text-sm font-medium text-slate-600 outline-none">
          {ex.instructions}
        </h2>
        <UzText mode={mode}>{ex.instructionsUz}</UzText>

        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (current) next();
            else submit();
          }}
        >
          {ex.type === "MULTIPLE_CHOICE" ? (
            <fieldset disabled={Boolean(current) || pending}>
              <legend className="mb-3 text-lg">{ex.prompt}</legend>
              <div className="space-y-2">
                {ex.options!.map((opt, i) => {
                  const isChosen = choice === i;
                  const showRight = current && !hideFeedback && opt === current.correctAnswer;
                  const showWrong = current && !hideFeedback && isChosen && !current.isCorrect;
                  return (
                    <label
                      key={i}
                      className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 ring-1 ${
                        showRight ? "bg-emerald-50 ring-emerald-400" : showWrong ? "bg-rose-50 ring-rose-400" : isChosen ? "bg-brand-50 ring-brand-600" : "ring-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <input type="radio" name="choice" value={i} checked={isChosen} onChange={() => setChoice(i)} className="accent-brand-600" />
                      <span>{opt}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : (
            <div>
              <p className="mb-3 text-lg" id={`prompt-${ex.id}`}>
                {ex.prompt}
              </p>
              <label htmlFor={`answer-${ex.id}`} className="sr-only">
                Your answer
              </label>
              {ex.type === "ERROR_CORRECTION" ? (
                <textarea
                  id={`answer-${ex.id}`}
                  aria-describedby={`prompt-${ex.id}`}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  disabled={Boolean(current) || pending}
                  rows={2}
                  maxLength={500}
                  placeholder="Rewrite the corrected sentence"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
              ) : (
                <input
                  id={`answer-${ex.id}`}
                  aria-describedby={`prompt-${ex.id}`}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  disabled={Boolean(current) || pending}
                  maxLength={100}
                  autoComplete="off"
                  placeholder="Type the missing word(s)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              )}
            </div>
          )}

          {error && <Alert tone="error">{error}</Alert>}

          {current && !hideFeedback && <FeedbackPanel feedback={current} mode={mode} />}

          <div className="flex justify-end">
            {current ? (
              <Button type="submit">{index + 1 >= total ? "Finish" : "Next"}</Button>
            ) : (
              <Button type="submit" disabled={!canSubmit || pending}>
                {pending ? "Checking…" : hideFeedback ? "Save answer" : "Check answer"}
              </Button>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
}

function FeedbackPanel({ feedback, mode }: { feedback: FeedbackDTO; mode: LanguageMode }) {
  return (
    <div aria-live="polite" className={`rounded-lg p-4 ring-1 ${feedback.isCorrect ? "bg-emerald-50 ring-emerald-200" : "bg-rose-50 ring-rose-200"}`}>
      <p className="font-medium">{feedback.isCorrect ? "Correct" : "Not quite"}</p>
      {!feedback.isCorrect && (
        <p className="mt-1 text-sm">
          Your answer: <span className="line-through decoration-rose-500">{feedback.yourAnswer}</span>
          <br />
          Correct: <strong>{feedback.correctAnswer}</strong>
        </p>
      )}
      {feedback.choiceNote && <p className="mt-2 text-sm text-slate-700">{feedback.choiceNote}</p>}
      <p className="mt-2 text-sm text-slate-800">{feedback.explanation}</p>
      <UzText mode={mode}>{feedback.explanationUz}</UzText>
    </div>
  );
}
