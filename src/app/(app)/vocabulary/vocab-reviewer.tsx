"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import type { VocabCardDTO, VocabRevealDTO } from "@/server/services/vocabulary";
import type { ReviewQuality } from "@/domain/srs";
import { Alert, Badge, Button, Card, EmptyState, Progress, buttonClass } from "@/components/ui";
import { UzText, type LanguageMode } from "@/components/uz-text";
import { completeVocabPlanItemAction, revealCardAction, submitReviewAction } from "../actions";

const QUALITY_LABEL: Record<ReviewQuality, { label: string; hint: string }> = {
  AGAIN: { label: "Again", hint: "Didn't know it, see it tomorrow" },
  DIFFICULT: { label: "Difficult", hint: "Recalled with effort" },
  GOOD: { label: "Good", hint: "Recalled correctly" },
  EASY: { label: "Easy", hint: "Instant recall" },
};

export function VocabReviewer({ cards, mode, planItemId }: { cards: VocabCardDTO[]; mode: LanguageMode; planItemId?: string }) {
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [reveal, setReveal] = useState<VocabRevealDTO | null>(null);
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
        const res = await completeVocabPlanItemAction(planItemId);
        if (res.ok) setPlanDone(true);
      });
    }
  }, [card, planItemId, planDone]);

  if (cards.length === 0) {
    return (
      <EmptyState title="Nothing to review right now">
        All cards are scheduled for later and today&apos;s new words are done. <Link href="/" className="text-brand-700 underline">Back to today</Link>
      </EmptyState>
    );
  }

  if (!card) {
    return (
      <Card className="space-y-3">
        <Progress value={cards.length} max={cards.length} label="Review progress" />
        <p className="font-medium">Review complete: {cards.length} card(s).</p>
        <p className="text-sm text-slate-600">Each card is now scheduled for its next review. Words you missed come back tomorrow.</p>
        <Link href="/" className={buttonClass("primary")}>Back to today&apos;s plan</Link>
      </Card>
    );
  }

  function check() {
    if (!answer.trim() || pending) return;
    setError(null);
    startTransition(async () => {
      const res = await revealCardAction({ itemId: card.itemId, response: answer });
      if (res.ok) setReveal(res.data);
      else setError(res.error);
    });
  }

  function dontKnow() {
    setError(null);
    startTransition(async () => {
      const res = await revealCardAction({ itemId: card.itemId, response: "" });
      if (res.ok) setReveal(res.data);
      else setError(res.error);
    });
  }

  function rate(quality: ReviewQuality) {
    setError(null);
    startTransition(async () => {
      const res = await submitReviewAction({ itemId: card.itemId, response: answer, quality });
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
          {card.isNew ? <Badge tone="blue">New word</Badge> : <Badge>Review</Badge>}
          <Badge>{card.partOfSpeech}</Badge>
        </div>
        <div>
          <p className="text-sm text-slate-500">Meaning</p>
          <p className="text-lg">{card.definition}</p>
          {card.uzbek && <UzText mode={mode} label="O'zbekcha tarjima (hint)">{card.uzbek}</UzText>}
        </div>
        <div>
          <p className="text-sm text-slate-500">Complete the sentence (starts with &quot;{card.firstLetter}&quot;)</p>
          <p className="text-lg italic">{card.gappedExample}</p>
        </div>

        {!reveal ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              check();
            }}
            className="flex flex-wrap gap-2"
          >
            <label htmlFor="vocab-answer" className="sr-only">Missing word</label>
            <input
              ref={inputRef}
              id="vocab-answer"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              maxLength={100}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2"
              placeholder="Type the word in the correct form"
            />
            <Button type="submit" disabled={!answer.trim() || pending}>Check</Button>
            <Button type="button" variant="ghost" onClick={dontKnow} disabled={pending}>I don&apos;t know</Button>
          </form>
        ) : (
          <div className="space-y-4" aria-live="polite">
            <div
              className={`rounded-lg p-4 ring-1 ${
                reveal.verdict === "correct" ? "bg-emerald-50 ring-emerald-200" : reveal.verdict === "wrong_form" ? "bg-amber-50 ring-amber-200" : "bg-rose-50 ring-rose-200"
              }`}
            >
              <p className="font-medium">
                {reveal.verdict === "correct" ? "Correct!" : reveal.verdict === "wrong_form" ? "Right word, check the form" : "The answer is:"}
              </p>
              <p className="mt-1 text-lg">
                <strong>{reveal.correctForm}</strong> <span className="text-sm text-slate-600">{reveal.ipa}</span>
              </p>
              <p className="mt-1 text-sm">{reveal.example}</p>
              {reveal.uzbek && <UzText mode={mode}>{reveal.uzbek}</UzText>}
              <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                <div>
                  <dt className="font-medium">Collocations</dt>
                  <dd className="text-slate-700">{reveal.collocations.join(" · ")}</dd>
                </div>
                {reveal.synonyms.length > 0 && (
                  <div>
                    <dt className="font-medium">Similar words</dt>
                    <dd className="text-slate-700">{reveal.synonyms.map((s) => `${s.word} (${s.note})`).join("; ")}</dd>
                  </div>
                )}
                {reveal.commonErrors.length > 0 && (
                  <div className="sm:col-span-2">
                    <dt className="font-medium">Watch out</dt>
                    <dd className="text-slate-700">{reveal.commonErrors.join("; ")}</dd>
                  </div>
                )}
              </dl>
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
