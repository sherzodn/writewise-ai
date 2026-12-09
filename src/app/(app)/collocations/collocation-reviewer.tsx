"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import type { CollocationCardDTO, CollocationRevealDTO } from "@/server/services/collocations";
import type { ReviewQuality } from "@/domain/srs";
import { Alert, Badge, Button, Card, EmptyState, Progress, buttonClass } from "@/components/ui";
import { UzText, type LanguageMode } from "@/components/uz-text";
import { completeCollocationPlanItemAction, revealCollocationAction, submitCollocationReviewAction } from "../actions";

const QUALITY_LABEL: Record<ReviewQuality, { label: string; hint: string }> = {
  AGAIN: { label: "Again", hint: "Didn't know it, see it tomorrow" },
  DIFFICULT: { label: "Difficult", hint: "Recalled with effort" },
  GOOD: { label: "Good", hint: "Recalled correctly" },
  EASY: { label: "Easy", hint: "Instant recall" },
};

const VERDICT = {
  correct: { title: "Correct!", cls: "bg-emerald-50 ring-emerald-200" },
  wrong_form: { title: "Right word, check the form", cls: "bg-amber-50 ring-amber-200" },
  known_error: { title: "That is a common learner error. The natural collocation is:", cls: "bg-rose-50 ring-rose-200" },
  incorrect: { title: "The answer is:", cls: "bg-rose-50 ring-rose-200" },
} as const;

export function CollocationReviewer({ cards, mode, planItemId }: { cards: CollocationCardDTO[]; mode: LanguageMode; planItemId?: string }) {
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [reveal, setReveal] = useState<CollocationRevealDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [planDone, setPlanDone] = useState(false);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const card = cards[index];

  useEffect(() => {
    inputRef.current?.focus();
  }, [index]);

  useEffect(() => {
    if (!card && planItemId && !planDone) {
      startTransition(async () => {
        const res = await completeCollocationPlanItemAction(planItemId);
        if (res.ok) setPlanDone(true);
      });
    }
  }, [card, planItemId, planDone]);

  if (cards.length === 0) {
    return (
      <EmptyState title="No collocations to review right now">
        Everything is scheduled for later and today&apos;s new collocations are done.{" "}
        <Link href="/gym" className="text-brand-700 underline">Use them in the Sentence Gym</Link>
      </EmptyState>
    );
  }

  if (!card) {
    return (
      <Card className="space-y-3">
        <Progress value={cards.length} max={cards.length} label="Review progress" />
        <p className="font-medium">Review complete: {cards.length} collocation(s).</p>
        <p className="text-sm text-slate-600">Recall is the first step; using a collocation in your own sentence is what makes it active.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/" className={buttonClass("primary")}>Back to today&apos;s plan</Link>
          <Link href="/gym" className={buttonClass("secondary")}>Sentence Gym</Link>
        </div>
      </Card>
    );
  }

  function check(response: string) {
    setError(null);
    startTransition(async () => {
      const res = await revealCollocationAction({ collocationId: card.collocationId, response });
      if (res.ok) setReveal(res.data);
      else setError(res.error);
    });
  }

  function rate(quality: ReviewQuality) {
    setError(null);
    startTransition(async () => {
      const res = await submitCollocationReviewAction({ collocationId: card.collocationId, response: answer, quality });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setReveal(null);
      setAnswer("");
      setIndex((i) => i + 1);
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Progress value={index} max={cards.length} label="Review progress" />
        <span className="shrink-0 text-sm text-slate-600">
          {index + 1} / {cards.length}
        </span>
      </div>
      <Card className="space-y-4">
        <div className="flex gap-2">
          {card.isNew ? <Badge tone="blue">New collocation</Badge> : <Badge>Review</Badge>}
          <Badge>{card.pattern}</Badge>
        </div>
        <div>
          <p className="text-sm text-slate-500">Meaning</p>
          <p className="text-lg">{card.meaning}</p>
          {card.uzbek && <UzText mode={mode} label="O'zbekcha tarjima (hint)">{card.uzbek}</UzText>}
        </div>
        <div>
          <p className="text-sm text-slate-500">Type the missing word</p>
          <p className="text-lg italic">{card.gappedExample}</p>
        </div>

        {!reveal ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (answer.trim() && !pending) check(answer);
            }}
            className="flex flex-wrap gap-2"
          >
            <label htmlFor="coll-answer" className="sr-only">Missing word</label>
            <input
              ref={inputRef}
              id="coll-answer"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              maxLength={100}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2"
              placeholder="The missing word"
            />
            <Button type="submit" disabled={!answer.trim() || pending}>Check</Button>
            <Button type="button" variant="ghost" onClick={() => check("")} disabled={pending}>I don&apos;t know</Button>
          </form>
        ) : (
          <div className="space-y-4" aria-live="polite">
            <div className={`rounded-lg p-4 ring-1 ${VERDICT[reveal.verdict].cls}`}>
              <p className="font-medium">{VERDICT[reveal.verdict].title}</p>
              <p className="mt-1 text-lg">
                <strong>{reveal.phrase}</strong>
              </p>
              <p className="mt-1 text-sm">{reveal.example}</p>
              {reveal.otherAnswers.length > 0 && (
                <p className="mt-2 text-sm text-slate-700">Also natural in the gap: {reveal.otherAnswers.join(", ")}</p>
              )}
              <p className="mt-2 text-sm text-slate-700">
                Avoid: <span className="line-through">{reveal.wrongAlternatives.join(", ")}</span>
              </p>
            </div>
            <div>
              <p className="mb-2 text-sm text-slate-600">How well did you recall it?</p>
              <div className="flex flex-wrap gap-2">
                {reveal.allowedQualities.map((q) => (
                  <Button key={q} variant={q === "AGAIN" ? "secondary" : "primary"} onClick={() => rate(q)} disabled={pending} title={QUALITY_LABEL[q].hint}>
                    {QUALITY_LABEL[q].label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </Card>
    </div>
  );
}
