# QA report: Phase 2 (AI Writing Examiner)

Date: 2026-12-09 · Reviewer: Claude Code (claude-code-qa-reviewer standards)

## Scope

- LLM provider abstraction (`src/server/ai`): Anthropic SDK provider plus a deterministic fake for tests.
- Versioned prompts (`writing-examiner-v1`, `revision-check-v1`) stored as immutable `PromptVersion` rows.
- Output schema `writing-evaluation-v1`, validated server-side (`src/domain/writing-evaluation.ts`).
- Evaluation of stored submissions, then integration with the Mistake Bank and the IELTS criterion skills.
- Revision workflow, `AIUsageLog`, and daily budgets.
- UI: `/writing` list, `/writing/[id]` evaluation page with revision forms, and Mistake Bank links.

## Results

| Check | Result |
|---|---|
| Typecheck, lint | Clean |
| Unit tests | 67/67 (12 new: band rounding, band validity, quote verification, schema/criteria checks, generic patterns, prompt hashing, fake output validity) |
| Integration tests | 24/24 (10 new: full evaluation side effects, retry, controlled failure, no retry on refusal/outage, daily budget, ownership, stale/concurrent claims, revision verdicts and anti-farming, prompt immutability) |
| E2E (Playwright, fake provider) | 4/4. The journey now covers submit → evaluate → estimated band shown → revise a passage → verdict |
| `next build` | Passes. The client bundle contains neither the API key name nor the examiner prompt text |

## Educational correctness (ai-writing-examiner skill)

- Bands are labelled as estimates everywhere. The confidence and limitations are shown, and the footer disclaimer remains.
- The overall band is computed deterministically from the four criteria. The model cannot inflate it.
- Evidence and sentence quotes must appear verbatim in the student's text. Invented quotes are dropped and counted, never repaired.
- Errors are separated from optional style suggestions. Style suggestions never enter the Mistake Bank.
- The correction is hidden until the student asks for it, so he revises independently first.
- One essay adds one observation per criterion, so the mastery caps prevent a single essay from producing a high state.

## Issues found during review and fixed

1. **Prompt injection.** The student's text could contain instructions aimed at the examiner. Fix: the text is passed inside tags, and the prompt tells the model to ignore instructions it contains. The output is validated in any case.
2. **Budget bypass through configuration.** A non-numeric `AI_DAILY_EVALUATIONS` value would have produced `NaN` and disabled the limit. Fix: invalid values fall back to the defaults.
3. **Writing-only mistakes had no exercises.** The Mistake Bank offered "Practise this" for generic `writing.*` patterns that have no exercises. Fix: the button is shown only when exercises exist; otherwise the card links to "Revise in your writing".

## Known limitations / follow-ups

- **No real-model run yet.** No real Anthropic call has been made, because there is no API key in `.env`. The SDK request shape follows the official TypeScript SDK (1.18) and is type-checked. A smoke evaluation with the key is the first step of the next check.
- **Calibration.** There is no calibration set of examiner-scored essays yet, so band accuracy is not yet measured.
- **Synchronous evaluation.** The evaluation runs synchronously in a server action. A background job queue would be better if evaluations become slow.
- **Task 1 not end to end.** The schema and validation support Task 1 criteria, but there are no Task 1 prompts with data yet (Phase 3).

**Verdict: Go**, after a smoke test with a real API key.
