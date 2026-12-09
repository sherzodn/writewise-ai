# IELTS Writing Master — Architecture & Roadmap

Owner role: Product Architect (`.claude/skills/product-architect`).
Status: Phase 1 implemented (see "Phase 1 — acceptance criteria").

## 1. Goal and user value

A personal IELTS Academic Writing coach for **Salohiddin**. He starts at about B1–B2 (to be verified) and is aiming for **Band 7.5**. He studies **90 minutes a day**, with Uzbek ⇄ English support that adapts over time.
The app works out what he can actually do, then gives him daily practice for his weakest skills that fits the time he has. It stores every attempt and mistake, so each session builds on the last.
It is built for a single student first, but every row of student data is keyed by `studentId`, so more students can be added later without a schema rewrite.

## 2. Stack and decisions

| Concern | Choice | Why |
|---|---|---|
| Web | Next.js 16 App Router, React 19, TypeScript (strict) | Preferred stack; Server Actions keep answer keys and business logic on the server |
| Styling | Tailwind CSS v4, small shadcn-style primitives in `src/components/ui` | Preferred stack, no runtime UI dependency |
| DB | PostgreSQL 17 + Prisma 7 (`prisma-client` generator, `@prisma/adapter-pg`) | Relational integrity, migrations |
| Validation | Zod 4 at every boundary: form input, content seeds, (Phase 2) LLM output | |
| Tests | Vitest (unit + DB integration), Playwright (E2E) | |
| LLM | Provider abstraction, Anthropic first. **Phase 2** | Phase 1 is fully deterministic |
| Caching | `cacheComponents` **disabled** | Every page is per-student and changes after each answer, so caching gains nothing and Suspense-everywhere adds complexity. Revisit for the static content library |

**Layering** (business logic stays out of UI components):

```
src/app/**            routes, Server Components, Server Actions (thin: auth → validate → service)
src/components/**     presentational + client interaction components (no business rules)
src/server/auth/**    password hashing, DB sessions, requireStudent() data-access guard
src/server/services/**  orchestration with Prisma (diagnostic, practice, vocabulary, plan, mistakes, dashboard)
src/domain/**         PURE deterministic logic, no I/O: srs, mastery, priority, daily-plan,
                      answer evaluation, mistake status, exercise selection, dates
src/content/**        versioned educational content (skills, exercises, vocabulary, prompts), Zod-validated
prisma/**             schema, migrations, seed
```

Services receive `(db, studentId, …)` explicitly, so they can be integration-tested without Next.js and every query is scoped to that student.

## 3. Data model

Shared educational content is kept separate from each student's progress.

**Content (shared):** `Skill`, `Exercise`, `VocabularyItem`, `Collocation`, `WritingPrompt`
**Identity:** `User`, `Session`, `LoginAttempt`, `StudentProfile`
**Progress (student-scoped):** `StudentSkill`, `StudentSkillHistory`, `DiagnosticAssessment`, `StudySession`, `ExerciseAttempt`, `StudentVocabulary`, `VocabularyReview`, `Mistake`, `MistakeOccurrence`, `DailyPlan`, `DailyPlanItem`, `WritingSubmission`

Key constraints:
- `StudentSkill (studentId, skillId)` unique; `StudentVocabulary (studentId, vocabularyItemId)` unique; `Mistake (studentId, patternKey)` unique; `DailyPlan (studentId, planDate)` unique.
- `Session.tokenHash` unique. Only a SHA-256 hash of the cookie token is stored.
- `ExerciseAttempt (studySessionId, exerciseId)` unique. Each exercise counts once per session, so double-submitting cannot inflate the evidence.
- Indexes on every `studentId` foreign key, plus `StudentVocabulary.dueAt` and `MistakeOccurrence.occurredAt`.
- Grammar topics are modelled as `Skill` rows with category `GRAMMAR`, which avoids a separate `GrammarTopic` table.

Deferred to later phases: `WritingEvaluation`, `WritingFeedback`, `PromptVersion`, `AIUsageLog` (Phase 2); `StudentCollocation` SRS, `LearningGoal`, `Achievement`, `Lesson`/`LearningModule` (Phase 3+).

## 4. Core workflows (Phase 1)

1. **Login**: email + password (scrypt). A random token is set in an httpOnly, SameSite=Lax cookie and only its hash is stored in the DB. Failed logins are rate-limited per email: 5 per 15 minutes.
2. **Onboarding / language mode**: `BILINGUAL` (Uzbek shown next to English), `ENGLISH_DOMINANT` (Uzbek behind a "Show Uzbek" toggle), `IMMERSION` (English only). It persists on the profile and changes how every exercise and explanation is shown.
3. **Diagnostic**: 30 closed items covering 6 grammar topics, vocabulary, collocations and sentence construction, plus a 40-minute Task 2 writing sample.
   - Closed items are marked on the server.
   - Each assessed skill gets a provisional estimate with low confidence (evidence = number of items answered).
   - The writing sample is stored verbatim with its prompt and marked `AWAITING_EVALUATION`. The five IELTS criterion skills stay **Not assessed**: no proficiency is guessed from missing data, and no exercise percentage is turned into a band.
4. **Practice session** (grammar topic, collocations, sentence construction, mistake review):
   - Exercises are chosen deterministically (see §5) and shown one at a time.
   - Answer keys never reach the client before an answer is submitted.
   - The server checks each answer, stores an `ExerciseAttempt`, updates mastery, and records or aggregates any mistake. It then returns the explanation, in Uzbek too if the language mode allows.
5. **Vocabulary SRS**: due cards and a capped number of new cards.
   - The student sees the definition, an example with a gap, and the Uzbek translation (depending on mode), then **types the word**. Recall is active production, not multiple choice.
   - A wrong answer is graded `AGAIN`. A right answer is self-rated `DIFFICULT` / `GOOD` / `EASY`.
   - SM-2-style scheduling updates the due date, interval and ease.
6. **Daily plan**: generated once per local day (Asia/Tashkent) from skill priorities, always summing to **≤ 90 min**. Each item states why it was chosen, in English and Uzbek. Items link to sessions, and completing the session marks the item done.
7. **Writing practice**: a timed Task 2 prompt. The submission is stored with a snapshot of the prompt, the word count and the time spent. AI evaluation of the stored submissions arrives in Phase 2, and the UI says so plainly.
8. **Mistake Bank**: recurring patterns with occurrence counts, every individual occurrence, an explanation and a status (`ACTIVE` → `IMPROVING` → `RESOLVED`). A **Practise this mistake** action starts a targeted session.
9. **Dashboard**: today's plan, the skill profile (state, evidence, last practised), vocabulary due count and the top recurring mistakes.

## 5. Business rules (deterministic, `src/domain`)

**Mastery** (`mastery.ts`):
- Proficiency `p ∈ [0,1]` is an exponentially weighted average of attempt scores, α = 0.25, adjusted by item difficulty. A hard item answered correctly counts slightly more; an easy item answered wrongly counts slightly more against.
- States: no evidence → `NOT_ASSESSED`; p < .40 `BEGINNER`; < .60 `DEVELOPING`; < .75 `COMPETENT`; < .90 `STRONG`; otherwise eligible for `MASTERED`.
- **Caps**: fewer than 5 evidence items → at most `DEVELOPING`. `MASTERED` needs evidence ≥ 15, distinct study days ≥ 3, and a mean of the last 5 scores ≥ .85. Otherwise the state is capped at `STRONG`. One correct answer can never produce mastery.

**Priority** (`priority.ts`, policy `priority-v1`, weights configurable):
`score = .35·errorFrequency + .25·recentWeakness + .20·ieltsImportance + .10·reviewDue + .10·prerequisite`, with every input normalised to [0,1]:
- `errorFrequency` = recurrence-weighted mistake occurrences in the last 14 days ÷ (attempts in the last 14 days + 3). It is a *rate* with a small-sample prior, so a skill with many attempts is not over-weighted.
- `recentWeakness` = 1 − mean of the last 5 scores. An unassessed skill gets a neutral 0.5 and the reason "not yet assessed"; it is never inferred to be weak or strong.
- `reviewDue` = min(1, days since last practice ÷ 7). Never practised → 1.
- `ieltsImportance` and `prerequisite` are content constants on `Skill`.
- Known correlation: `errorFrequency` and `recentWeakness` share a source. The 14-day window versus the last 5 attempts and the recurrence weighting reduce the overlap; this is documented rather than hidden.
- The reason text names the dominant factor or factors.

**Daily plan** (`daily-plan.ts`):
- Base split: Vocab/SRS 15, Collocations 10, Grammar 15, Sentence 15, Writing 25, Mistake review 10.
- Reallocation:
  - Few vocabulary cards due → vocab block shrinks to 10.
  - No active mistakes → the review block goes to the top grammar topic.
  - Grammar time is split across the top 1–2 topics.
  - Before the diagnostic is done, the plan is Diagnostic 60 + Vocab 15.
- The total is asserted to be ≤ the budget, and the time is never padded.

**SRS** (`srs.ts`, config `srs-v1`):
- AGAIN → interval reset to 1 day (relearning), ease −0.20, lapses +1.
- DIFFICULT → interval × 1.2, ease −0.15.
- GOOD → interval × ease.
- EASY → interval × ease × 1.3, ease +0.15.
- First successful steps: 1 day, then 3 days. Ease is clamped to [1.3, 3.0] and the interval is capped at 180 days.

**Mistakes** (`mistakes.ts`):
- Each closed exercise has a `mistakeCategory/Subcategory/patternKey`. A wrong answer upserts `Mistake (studentId, patternKey)`, increments `occurrenceCount` and appends a `MistakeOccurrence` holding the original and corrected text.
- A correct answer on an exercise with the same patternKey increases `correctStreak`: ≥ 3 → `IMPROVING`, ≥ 6 → `RESOLVED`.
- Any new occurrence resets the pattern to `ACTIVE`.

**Answer evaluation** (`evaluate.ts`):
- Multiple choice: compare the index.
- Gap fill and error correction:
  - The response is normalised (case, whitespace, curly → straight quotes, trailing punctuation).
  - It is compared against a list of **accepted answers**, so more than one valid structure is accepted.
  - Open production is not marked in Phase 1.

**Exercise selection** (`selection.ts`):
- Diagnostic items are excluded from practice.
- Items attempted in the last 48 hours rank lower, and items matching active mistake patterns rank higher.
- Difficulty is targeted at about `1 + p·4`.
- Near-duplicates are avoided via `groupKey`.
- Ties are broken by a seeded shuffle, so the selection is reproducible.

## 6. Security

- Every service query filters by `studentId`, which comes from the server session, never from client input.
- Server Actions re-check ownership of `StudySession` and `DailyPlanItem` before writing.
- Answer keys are removed from the DTOs sent to the client.
- Zod validates all action inputs, and React escaping handles rendering (no `dangerouslySetInnerHTML`).
- No secrets in the repo: `.env` is gitignored and `.env.example` is provided. The seed password comes from `SEED_STUDENT_PASSWORD`.
- Login rate limiting; generic "invalid email or password" error.
- Phase 2: rate limiting and a per-day budget for AI calls, with the API key used only on the server.

## 7. Roadmap

| Phase | Scope |
|---|---|
| **1 Foundation & diagnostic** (done) | Auth, profile and language mode, diagnostic, mastery model, grammar/collocation/sentence practice, vocabulary SRS, Mistake Bank, adaptive daily plan, writing practice capture, dashboard, tests |
| 2 AI Writing Examiner | LLM provider abstraction (Anthropic), `PromptVersion`, `AIUsageLog`, versioned JSON evaluation schema + Zod validation + retry. Evaluation of stored Task 2 (then Task 1) submissions against the four criteria, with band **estimates**. Sentence-level feedback creates `MistakeOccurrence`s; revision workflow; AI-marked open production (vocabulary sentences, sentence combining) |
| 3 Paragraph Lab & Sentence Gym | Paragraph exercises with rubrics, Task 1 visuals generated from defined data (Recharts) for all chart types, phrase library, collocation SRS |
| 4 Analytics & curriculum | 90-day curriculum calendar, weekly reports, trend charts, milestone assessments at days 30/60/90, timed mocks, language mode recommendation |
| 5 Multi-student | Admin, sign-up/invite, per-student content assignment |

## 8. Phase 1 — acceptance criteria

1. Unauthenticated requests to app pages redirect to `/login`. A wrong password shows a generic error, and the 6th failure within 15 minutes is blocked.
2. Completing the diagnostic persists every attempt, sets provisional `StudentSkill` states (capped at `DEVELOPING`), keeps the IELTS criteria `NOT_ASSESSED` and stores the writing sample.
3. A practice answer is marked on the server. Wrong answers create or aggregate a Mistake, and the explanation respects the language mode.
4. A vocabulary review updates `dueAt` according to the SRS rules, and AGAIN brings the card back tomorrow.
5. The daily plan is persisted once per day, totals ≤ 90 minutes, and gives a reason for every item. Completing the linked session marks the item done.
6. Student B cannot read or write student A's sessions (integration test).
7. Typecheck, lint, unit, integration and E2E tests pass.

## 9. Known limitations (Phase 1)

- No AI marking yet: writing submissions wait for evaluation, and open-ended production is not marked.
- The content set is small (30 vocabulary items, 74 exercises: 30 diagnostic and 44 practice, plus 5 writing prompts). Practice sessions can therefore be shorter than their planned minutes until more content is added. The content was written for this project and still needs review by a qualified IELTS teacher.
- Diagnostic estimates are provisional and based on few items. The UI says so.
