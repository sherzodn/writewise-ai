# Phase 1 QA report

Reviewer role: `claude-code-qa-reviewer`. Date: 2026-12-09.

## 1. Overall status

**Phase 1 is complete and every automated check passes.** The core workflows persist data, are scoped to the signed-in student, and are covered from service level to the browser.

## 2. Checks run and results

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | Pass |
| Lint | `npm run lint` | Pass (0 problems) |
| Unit tests | `npm test` | 55 / 55 pass |
| Integration tests (real PostgreSQL 17) | `npm run test:integration` | 14 / 14 pass |
| End-to-end (Playwright, Chromium desktop + Pixel 7) | `npm run test:e2e` | 4 / 4 pass |
| Production build | `npx next build` | Pass |
| Client bundle scan | grep `.next/static` for answer keys, content explanations, DB credentials, password hashing | No matches |

**What the tests cover:**
- **Domain rules.** SRS scheduling and bounds. Mastery caps (no mastery after one answer, single-day cap, MASTERED needs evidence across days). Exact priority weights, plus fairness via an error *rate*. Neutral handling of unassessed skills. The plan never exceeds budgets from 30 to 180 minutes. Mistake status transitions. Answer normalisation and accepted variants. Selection is deterministic and avoids near-duplicates.
- **Content.** Schema and cross-reference validation, and every answer key accepted by the evaluator. Error-correction prompts are not accepted as answers. Every vocabulary form is recallable.
- **Integration.**
  - The diagnostic stores every attempt, caps estimates as provisional, keeps the IELTS criteria unassessed and stores the writing verbatim with its prompt.
  - Unfinished or duplicate diagnostic completion is rejected.
  - Mistakes are recorded and aggregated across sessions, and a double submit returns the first result.
  - Finishing a session marks its plan item done, and immersion mode hides Uzbek.
  - Vocabulary: AGAIN brings a card back tomorrow, and disallowed ratings and early reviews are rejected.
  - The plan is generated once per day within budget.
  - Login rate limiting, hashed session tokens, expired or forged sessions.
  - **Student isolation:** student B is refused access to A's sessions, plan items, mistake patterns and writing plan items.
- **E2E.**
  - Unauthenticated users are redirected and a wrong password shows a generic error.
  - Full journey: login, diagnostic (30 items with no feedback shown), writing sample, results, dashboard evidence, Mistake Bank targeted session with a bilingual explanation, vocabulary recall (wrong answer offers only "Again"), writing submission, switching to immersion removes Uzbek, sign out.
  - No horizontal overflow on a phone-sized screen.

## 3. Findings by severity

**Critical:** none.

**High:** none open.
- *Fixed during review:* during the diagnostic, correctness and correct answers were sent to the browser for answered items, although the UI hid them. Feedback is now withheld on the server until the diagnostic is completed, and an integration test asserts it.

**Medium:**
1. Content volume: 44 practice items across 8 skills. A 15-minute plan block allows up to 12 items, but most skills have only 5–8 practice items, so sessions are shorter than planned and repeat sooner. → Expand content (the selection policy already deprioritises items seen in the last 48 hours).
2. Login rate limiting is per email only, with no per-IP limit, so credential stuffing across many emails is not throttled. That is acceptable for a single-student deployment and should be revisited before multi-student use.
3. Writing submissions cannot be evaluated until Phase 2. The UI says so plainly, but the "Writing" plan block currently gives no feedback beyond a self-check reminder.

**Low:**
1. After the diagnostic, today's plan is not regenerated (by design, to respect the daily budget); the evidence-based plan starts the next day.
2. Days with no plan activity are not tracked as "missed".
3. Practice items are presented one at a time. There is no session timer or pause control beyond leaving and resuming.

## 4. Files and areas affected

- Diagnostic feedback fix: `src/server/services/practice.ts`, `src/components/exercise-runner.tsx`, `tests/integration/workflows.test.ts`.

## 5. Fixes applied

- Server-side withholding of diagnostic feedback (above).
- Content validator: the duplicate check now compares prompt and options. It had caught two questions with identical stems ("Which of these is a complete sentence?") but different options.

## 6. Remaining risks

- Educational content was written to the `exercise-content-designer` standard but has **not been reviewed by a qualified IELTS teacher**. In particular, the Uzbek translations and the IPA should be checked by a native speaker or teacher.
- Diagnostic estimates rest on 3–4 items per skill. They are labelled provisional, but early plans will be noisy.
- The priority policy (`priority-v1`) and the mastery thresholds are initial values that need tuning with real usage data.

## 7. Tests still needed

- Performance with a long history (thousands of attempts) for the priority and plan queries.
- Concurrency test for simultaneous answer submission from two tabs (handled by the unique constraint and a retry, but not load-tested).
- Automated accessibility audit (for example axe) in E2E. Keyboard flow and labels were reviewed manually.
- Phase 2: examiner output schema validation, prompt versioning, AI rate limits.

## 8. Recommendation

**Go for Phase 2 (AI Writing Examiner).** In parallel, expand the practice content (Medium #1) and get a teacher review of the content.
