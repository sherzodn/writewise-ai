# QA report: Phase 3 (Paragraph Lab & Sentence Gym)

Date: 2026-12-09 · Reviewer: Claude Code (claude-code-qa-reviewer standards)

## Scope

- Task 1 visuals defined as data (`src/domain/task1-visual.ts`), rendered with Recharts / SVG (`src/components/task1-visual.tsx`), snapshotted on submission and sent to the examiner as text with computed facts.
- Open production marked by the AI against rubrics: Sentence Gym (`/gym`) and Paragraph Lab (`/paragraphs`), prompt `open-production-v1`, validation in `src/domain/open-production.ts`, service `src/server/services/open-production.ts`.
- Collocation SRS (`/collocations`, `src/domain/collocation-recall.ts`, `src/server/services/collocations.ts`).
- Phrase library (`/phrases`, `src/content/phrases.ts`).
- Daily plan `plan-v2`: `COLLOCATION_SRS`, `SENTENCE_GYM` and `PARAGRAPH` activities.
- Migration `phase3_paragraph_lab_sentence_gym`.

## Results

| Check | Result |
|---|---|
| Typecheck, lint | Clean |
| Unit tests | 87/87 (20 new: visual consistency and computed facts, map change description, rubric scoring and verdicts, output validation, quote verification, pre-check, whole-word matching, selection rules, collocation recall on all content, plan v2 rules and budget) |
| Integration tests | 34/34 (10 new: marking side effects, Mistake Bank linkage, pre-check without AI, retry and failure modes, budget, hidden model answers and fresh task selection, plan block completion and ownership, collocation SRS scheduling and plan item, Task 1 snapshot → examiner data → Task Achievement) |
| E2E (Playwright, fake provider) | 5/5. The new journey covers the Task 1 chart, a collocation card with a known learner error, phrase library filtering → focused Sentence Gym, a pre-check error, a marked answer, and a guided Paragraph Lab answer |
| `next build` | Passes. The client bundle contains no model answers, no prompt text and no API key name |

## Educational correctness

- The chart and the AI's data come from one object. Computed facts (start/end, change, highest/lowest, map additions/removals) let the examiner check accuracy without estimating from a picture.
- Rubrics judge criteria, not similarity to a reference answer. The model answer is labelled "one good answer (not the only correct one)", together with acceptable variations.
- Errors are separated from style. The open-production schema has no style category for errors, and the prompt says a correct sentence is not an error.
- The student revises before seeing corrections: corrections and the improved version stay hidden until requested.
- Scaffold before open production: the plan uses closed sentence practice until there is enough accurate evidence. With no evidence it never assumes a level, and the task difficulty starts at a moderate 2.
- PEEL is optional: the guided mode only joins the parts, and the rubric accepts any coherent structure ("concluding sentence optional").
- Content self-checks: every model answer passes its own task's pre-check, every collocation's answer reproduces its example, and every chart's data is internally consistent.

## Issues found during review and fixed

1. **The result disappeared after marking (High).** The server re-render after an answer selected the next task and reset the answer view. Fix: the runner keeps the answered task until the student clicks "Next task" (caught by E2E).
2. **E2E clashed with a running `npm run dev` (Medium).** Fix: the E2E server uses its own build directory (`NEXT_DIST_DIR=.next-e2e`), which is ignored by git and ESLint.
3. **Corrections were shown immediately in the Gym (Medium, educational).** Fix: each correction and the improved version are now behind "try it yourself first" disclosures.
4. **Task type monotony.** "Next suggested" would have served all Task 2 prompts before any Task 1. Fix: when usage ties, prompts alternate Task 1 and Task 2.
5. **Dashboard label duplication** ("Collocation review: Collocations"). Fixed.
6. **Intermittent Vitest failures** (`Cannot read properties of undefined (reading 'config')` / "failed to find the current suite"). Cause: on Windows, Vitest loads itself twice when the working directory has a lowercase drive letter (`c:\...`). Running from `C:\...` fixes it. This is an environment issue, not an app bug; noted in the README.

## Remaining risks / follow-ups

- Rubric ratings and bands come from one uncalibrated model. A calibration set rated by qualified teachers is still needed.
- No real Anthropic call has been made in this environment (no API key). The first real run should be checked by hand: rubric ids returned, quote verification rate, latency.
- Content volume is small: 22 open tasks and 7 Task 1 visuals. The Gym starts repeating after a few days, and the selection allows repeats only when everything has been seen within 3 days.
- Map visuals are schematic block plans. The process diagram is a numbered flow, not an illustrated diagram.
- The new-collocation cap is checked outside the review transaction; a simultaneous double click could introduce one extra card (harmless).

## Recommendation

**Go** for Phase 4. Before relying on the scores, do a manual review of real-model output once an API key is configured.

## Addendum: AI modes (manual copy-and-paste, model tiers)

- Added after Phase 3: the `api` / `manual` / `off` modes and the Opus/Sonnet tiers (see ARCHITECTURE §5 "AI modes and models").
- Tests: unit 93/93 (6 new: tiers, mode selection, prompt building, reply extraction, single-shot provider); integration 39/39 (5 new: default mode, the open-answer flow without a model answer in the prompt, a bad paste explained and nothing stored, no budget in manual mode, evaluation and revision from pasted replies with the same validation, ownership); E2E 5/5.
- Checked by hand in the browser with no key: the prompt is shown, the answer is locked, and a non-JSON paste gives a clear message.
- Risk: manual results are self-reported; they are labelled and stored with provider `manual`.
