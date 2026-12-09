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
| LLM | `LlmProvider` abstraction (`src/server/ai`): Anthropic SDK (`claude-opus-5-5`, structured outputs, streaming, server-side refusal fallback) + deterministic `FakeProvider` for tests/E2E | Learning logic stays deterministic; the model only produces evaluations, which are validated before use |
| Caching | `cacheComponents` **disabled** | Every page is per-student and changes after each answer, so caching gains nothing and Suspense-everywhere adds complexity. Revisit for the static content library |

**Layering** (business logic stays out of UI components):

```
src/app/**            routes, Server Components, Server Actions (thin: auth → validate → service)
src/components/**     presentational + client interaction components (no business rules)
src/server/auth/**    password hashing, DB sessions, requireStudent() data-access guard
src/server/ai/**      LLM provider abstraction (anthropic, fake), versioned system prompts
src/server/services/**  orchestration with Prisma (diagnostic, practice, vocabulary, plan, mistakes, dashboard)
src/domain/**         PURE deterministic logic, no I/O: srs, mastery, priority, daily-plan,
                      answer evaluation, mistake status, exercise selection, dates
src/content/**        versioned educational content (skills, exercises, vocabulary, prompts), Zod-validated
prisma/**             schema, migrations, seed
```

Services receive `(db, studentId, …)` explicitly, so they can be integration-tested without Next.js and every query is scoped to that student.

## 3. Data model

Shared educational content is kept separate from each student's progress.

**Content (shared):** `Skill`, `Exercise`, `VocabularyItem`, `Collocation` (with a gapped example for SRS recall), `WritingPrompt` (Task 1 prompts carry `visual`: the chart data; `mockOnly` marks full-length Task 2 prompts reserved for mock exams), `Phrase` (phrase library), `OpenTask` (Sentence Gym / Paragraph Lab task with rubric and hidden model answers)
**Identity:** `User`, `Session`, `LoginAttempt`, `StudentProfile`
**AI examiner (Phase 2):** `PromptVersion` (immutable prompt text + hash), `AIUsageLog` (every model call: tokens, latency, status, local day), `WritingEvaluation` (1:1 with a submission; four criterion bands, server-computed overall band, full validated JSON), `WritingFeedback` (sentence items, linked to a `Mistake` for errors), `WritingRevision` (the student's own rewrite + AI verdict)
**Progress (student-scoped):** `StudentSkill`, `StudentSkillHistory`, `DiagnosticAssessment`, `StudySession`, `ExerciseAttempt`, `StudentVocabulary`, `VocabularyReview`, `StudentCollocation`, `CollocationReview`, `OpenTaskAttempt` (AI-marked open answer: verdict, server-computed score, validated result), `Mistake`, `MistakeOccurrence` (source: exercise attempt, writing submission or open attempt), `DailyPlan`, `DailyPlanItem`, `WritingSubmission` (with `visualSnapshot` for Task 1; context `DIAGNOSTIC` / `PRACTICE` / `MOCK`)
**Analytics & curriculum (Phase 4, student-scoped):** `Checkpoint` (day-30/60/90 retest: a `CHECKPOINT` study session over the diagnostic items plus a linked mock exam; unique per student and number), `MockExam` (one Task 1 + one Task 2 prompt, server deadline, the two submissions, overtime), `WeeklyReport` (immutable snapshot of a finished programme week, with its policy version). `StudentProfile` gains `languageModeChangedAt` and `languageSuggestionDismissedAt`. The 13-week curriculum is code content (`src/content/curriculum.ts`), validated by tests.

Key constraints:
- `StudentSkill (studentId, skillId)` unique; `StudentVocabulary (studentId, vocabularyItemId)` unique; `Mistake (studentId, patternKey)` unique; `DailyPlan (studentId, planDate)` unique.
- `Session.tokenHash` unique. Only a SHA-256 hash of the cookie token is stored.
- `ExerciseAttempt (studySessionId, exerciseId)` unique. Each exercise counts once per session, so double-submitting cannot inflate the evidence.
- Indexes on every `studentId` foreign key, plus `StudentVocabulary.dueAt` and `MistakeOccurrence.occurredAt`.
- Grammar topics are modelled as `Skill` rows with category `GRAMMAR`, which avoids a separate `GrammarTopic` table.

Deferred to later phases: `LearningGoal`, `Achievement`, `Lesson`/`LearningModule` (Phase 5+).

## 4. Core workflows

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
7. **Writing practice**: a timed Task 2 prompt. The submission is stored with a snapshot of the prompt, the word count and the time spent, then opens on `/writing/[id]`.
10. **AI evaluation (Phase 2)** — `services/examiner.ts`, triggered by the student for a stored practice or diagnostic submission:
    1. Ownership check, daily budget check, then an atomic claim `AWAITING_EVALUATION → EVALUATING` (a claim older than 10 minutes counts as abandoned). Concurrent requests evaluate once.
    2. The request contains the exact prompt snapshot, instructions, minimum words, computed word count and the full response, plus the catalogue of known mistake `patternKey`s. The system prompt (`writing-examiner-v1`) is version-controlled and cached.
    3. The reply must match `writing-evaluation-v1` (`src/domain/writing-evaluation.ts`). `checkEvaluation` enforces: the task type matches; exactly the four criteria for that task; bands 0–9 in half steps; non-empty feedback; every error has a correction. Quotes not found verbatim in the student's text are **dropped and counted**, never repaired; if most sentence items are unverifiable, the reply is rejected.
    4. A rejected or truncated reply is retried once (2 calls max). Refusals and outages are not retried. Every call is logged in `AIUsageLog`. On final failure the claim is released and the student sees a controlled message; nothing is stored or fabricated.
    5. On success, in one transaction: `WritingEvaluation` + `WritingFeedback` rows; each **error** item becomes a `MistakeOccurrence` (known pattern → merges with practice mistakes; otherwise a generic `writing.*` pattern); optional style suggestions are never mistakes; each criterion band is folded into the matching `ielts.*` skill as one observation (`score = band/9`, difficulty 3), so the usual provisional caps apply; the submission becomes `EVALUATED`.
11. **Revision workflow**: for each flagged error the student rewrites the passage (the correction stays hidden until requested). `revision-check-v1` returns `FIXED | PARTIALLY_FIXED | NOT_FIXED` with a comment. The first `FIXED` per item counts as a correct use of the pattern (`recordPatternSuccess`), so repeated submissions cannot farm progress.
12. **Task 1 with visuals (Phase 3)**: each Task 1 prompt defines its data first (`src/domain/task1-visual.ts`: line, bar, pie, table, process, map, mixed). The chart is rendered from that data with Recharts (plus a data-table view), the submission snapshots it (`visualSnapshot`), and the examiner request contains the same data as text with computed facts (start/end, highest/lowest, map additions/removals). The AI never reads values from an image and never invents them.
13. **Sentence Gym (Phase 3)** `/gym`: open sentence production (a vocabulary word or collocation in an original sentence, academic phrases, sentence combining). **Paragraph Lab** `/paragraphs`: one developed paragraph against a rubric, with an optional guided mode (topic sentence → explanation → example → link) that simply joins the parts; any coherent structure is accepted. Flow: deterministic pre-check (length, sentence count, required forms, copying; no AI call, no budget used) → `open-production-v1` rates each rubric criterion → server validation → `OpenTaskAttempt`, skill observation, verified errors → Mistake Bank. Model answers are revealed only after the attempt; corrections stay hidden until requested.
14. **Collocation SRS (Phase 3)** `/collocations`: the student types the missing collocate in a gapped example. Same SM-2 scheduler as vocabulary, 5 new collocations a day. A typical wrong collocate ("do a decision") is recognised and only allows AGAIN.
16. **90-day programme (Phase 4)**: day 1 is the local day the diagnostic was completed. 13 weeks (four stages: foundation → sentences and paragraphs → IELTS task development → performance), each with objectives (EN/UZ), focus skills, a preferred writing task/question types and, in weeks 10–12, a mock exam. The dashboard shows the week; `/progress` shows the programme, the weekly reports, the charts and the skill table.
17. **Checkpoints (Phase 4)** `/checkpoint`: at days 30, 60 and 90 the plan holds a 30-minute retest with the diagnostic's closed items (answers withheld until finished) and a 60-minute mock exam. The comparison table puts the diagnostic and every checkpoint side by side, with the writing estimate (diagnostic essay, then the checkpoint mock).
18. **Mock exam (Phase 4)** `/mock`: one server-timed 60-minute window for Task 1 (with its visual) and a full Task 2; drafts are kept in the browser, the tasks can be switched freely, and both are submitted at 00:00. Each task is evaluated by the normal examiner (API or manual mode).
19. **Weekly report (Phase 4)** `/progress/week/N`: plan completion, active days, practice accuracy, recall, Gym/Lab answers, texts, mistakes, skill changes, evaluations and 2–3 recommendations in English and Uzbek.
20. **Language-mode suggestion (Phase 4)**: a dashboard card proposes one step (more English or more support) with the reason; "Switch" or "Not now". It is never applied automatically.
15. **Phrase library (Phase 3)** `/phrases`: phrases grouped by function (overview, trends, comparing, process, opinion, hedging, cause/effect, concession, examples, concluding) with pattern, example, Uzbek and common errors, filterable by Task 1/2, linking to focused Sentence Gym practice.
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

**Daily plan** (`daily-plan.ts`, policy `plan-v2`):
- Base split: Vocab/SRS 15, Collocations 10, Grammar 15, Sentence 15, Writing 25, Mistake review 10.
- Reallocation:
  - Few vocabulary cards due → vocab block shrinks to 10.
  - No active mistakes → the review block goes to the top grammar topic.
  - Grammar time is split across the top 1–2 topics.
  - Before the diagnostic is done, the plan is Diagnostic 60 + Vocab 15.
  - Collocations: collocation SRS when cards are due or new ones are available; otherwise targeted collocation practice.
  - Sentence: closed (scaffolded) practice until `sentence.construction` has ≥ 4 evidence items with a recent mean ≥ 60%; then the AI-marked Sentence Gym. Without AI, always closed practice.
  - Writing: a full Task 1/Task 2 practice task, unless a full task was written in the last 2 days, in which case the block is the Paragraph Lab. Practice prompts alternate Task 1 and Task 2.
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
  - Open production is marked by the AI against a rubric (Phase 3, below).

**Exercise selection** (`selection.ts`):
- Diagnostic items are excluded from practice.
- Items attempted in the last 48 hours rank lower, and items matching active mistake patterns rank higher.
- Difficulty is targeted at about `1 + p·4`.
- Near-duplicates are avoided via `groupKey`.
- Ties are broken by a seeded shuffle, so the selection is reproducible.

**AI evaluation rules** (`writing-evaluation.ts`, `services/examiner.ts`):
- Overall band = mean of the four criterion bands rounded to the nearest half band (.25 → .5, .75 → next band), computed on the server. The model's own overall estimate is stored only for calibration.
- All bands are labelled estimates in the UI, with the model's confidence and limitations.
- Budgets (per student, per local day, counted on first attempts only): `AI_DAILY_EVALUATIONS` (default 6), `AI_DAILY_REVISION_CHECKS` (default 40). Invalid values fall back to the defaults.
- A published prompt id is immutable: `syncPromptVersions` refuses a changed text with the same id. Change a prompt by adding `…-v2`.

**Curriculum** (`curriculum.ts`, `curriculum-v1`):
- Programme day = calendar days since the diagnostic day + 1 (student's time zone); week = ⌈day / 7⌉, capped at 13. Planning stages, not promises: no date is tied to a band.
- Week focus: the week's skills get +0.15 priority with the reason "This week's focus …". An earlier week's practice skill is **carried over** (up to 2) while it has ≥ 5 evidence items and a recent mean < 60%, so the calendar never moves a student past a weak prerequisite. Weeks 11–13 pick the two weakest measured skills; with no evidence they pick nothing (no inference from missing data).
- Practice prompts follow the week's task type and question types (least used first); mock-only prompts are never offered as practice.
- Checkpoint `n` is due from day 30·n until its retest is finished (a missed one is still taken first). A mock is due when a checkpoint needs one or the week asks for one and none was submitted this week, and only if the budget has 60 minutes.
- Plan `v3`: fixed blocks first (retest 30, mock 60, never scaled), then the regular plan fitted into the remaining minutes; on a mock day the writing block is dropped. The total never exceeds the budget.
- Mock estimate = (Task 1 band + 2 × Task 2 band) / 3, rounded to the nearest half band; shown only when both tasks are evaluated. Late submissions are accepted with the overtime recorded; before the deadline each task needs ≥ 20 words, at the deadline any non-empty text is accepted.

**Weekly report** (`weekly-report.ts`, `report-v1`): computed from stored evidence grouped by local day; finished weeks are stored once and reused, the current week is live. Recommendations in priority order: completion < 60%; a pattern repeated ≥ 3 times; the weakest skill with ≥ 3 answers that week and an estimate < 60%; no full text in a finished week; vocabulary recall < 70% over ≥ 20 reviews; otherwise one encouraging line naming next week. At most 3. Rates from fewer than 5 items are shown as "too few to judge".

**Language mode** (`language-mode.ts`, `lang-v1`): one step at a time, from closed-practice accuracy over the last 14 days. Bilingual → English-dominant: ≥ 14 days in the mode, programme day ≥ 14, ≥ 40 answers, ≥ 75%. English-dominant → immersion: programme day ≥ 35, ≥ 60 answers, ≥ 80%. One step back: ≥ 7 days in the mode, ≥ 20 answers, < 55%. "Not now" silences suggestions for 7 days.

**AI modes and models** (`src/server/ai/index.ts`, `manual.ts`):
- `api` (an API key is set): two model tiers. `examiner` (full Task 1/Task 2 evaluation): `ANTHROPIC_MODEL`, default `claude-opus-5-5`, effort `high`. `light` (revision checks, Sentence Gym, Paragraph Lab): `ANTHROPIC_MODEL_LIGHT`, default `claude-sonnet-5-5`, effort `medium` (`ANTHROPIC_EFFORT_LIGHT`). The usage log records the model used for every call.
- `manual` (no key; the default unless `AI_MANUAL_MODE=off`): the server builds one self-contained prompt (system prompt + request + JSON schema). The student pastes it into **their own** Claude chat and pastes the reply back. The reply goes through the same validation (schema, verbatim quotes, rubric ids, band arithmetic) via a single-shot `PastedReplyProvider` (no retry). It is stored with provider `manual`, logged with zero tokens, and has no daily budget because the server pays nothing. A pasted reply is refused in `api` mode, so API results can never be replaced by pasted ones.
- Integrity: manual results are self-reported (the student controls the pasted text), and the UI labels them. Manual prompts never contain model answers; the open-task prompt says "judge against the rubric alone". The answer is locked while its prompt is shown, so the reply always matches the text it marks.
- Why not route the app through a Claude.ai subscription: a subscription is for its owner's personal use in Claude's own apps. An app calling Claude for its users needs an API key. Manual mode keeps the student in their own chat instead.
- `off`: no AI marking; the plan falls back to closed practice.

**Open production rules** (`open-production.ts`, policy `open-v1`, prompt `open-production-v1`):
- The model rates every rubric criterion exactly once (`MET` / `PARTLY` / `NOT_MET`); missing, unknown or duplicate ids reject the reply. Score = weighted mean (1 / 0.5 / 0), computed on the server. Verdict: ≥ 0.8 `MEETS`, ≥ 0.5 `PARTLY`, else `NOT_YET`.
- Errors must quote the answer verbatim (unverifiable ones are dropped; a reply where most are invented is rejected); at most 6; style preferences are not errors. One retry on malformed output, none on refusal or outage; nothing is stored on failure.
- Each marked answer is one observation for the task's skill at the task's difficulty, so the mastery caps (evidence, distinct days) still apply.
- Task selection: target difficulty from evidence (none → 2; mean ≥ .8 with ≥ 3 items → 4; ≥ .6 → 3; else 2), tasks from the last 3 days skipped while others remain, unseen first, a different kind from the last task, SRS-deck words first; deterministic.
- A plan block is done after `round(minutes·60 / average task seconds)` answers (1–8).
- Budget: `AI_DAILY_OPEN_CHECKS` (default 40) answers per local day.
- Content checks: every model answer must pass its own task's pre-check; every collocation's first accepted answer must reproduce its example; Task 1 data must be internally consistent (series lengths, pies summing to 100, map features inside the plan).

## 6. Security

- Every service query filters by `studentId`, which comes from the server session, never from client input.
- Server Actions re-check ownership of `StudySession` and `DailyPlanItem` before writing.
- Answer keys are removed from the DTOs sent to the client.
- Zod validates all action inputs, and React escaping handles rendering (no `dangerouslySetInnerHTML`).
- No secrets in the repo: `.env` is gitignored and `.env.example` is provided. The seed password comes from `SEED_STUDENT_PASSWORD`.
- Login rate limiting; generic "invalid email or password" error.
- AI: `ANTHROPIC_API_KEY` is read only on the server (never `NEXT_PUBLIC_`); the production build was scanned for the key and the prompt text. Per-student daily budgets cap spend. `LLM_PROVIDER=fake` is refused when `NODE_ENV=production`.
- Checkpoints, mock exams and weekly reports are loaded by id **and** `studentId`; a plan item passed to them must belong to the student and have the matching activity. Checkpoint answers are withheld until the retest is finished; a mock exam is claimed atomically on submit, so a double submit cannot create two pairs of texts.
- The student's text is passed as data inside tags, and the examiner prompt tells the model to ignore instructions in it. Every model output is validated server-side before it touches the database.

## 7. Roadmap

| Phase | Scope |
|---|---|
| **1 Foundation & diagnostic** (done) | Auth, profile and language mode, diagnostic, mastery model, grammar/collocation/sentence practice, vocabulary SRS, Mistake Bank, adaptive daily plan, writing practice capture, dashboard, tests |
| **2 AI Writing Examiner** (done) | LLM provider abstraction (Anthropic + fake), `PromptVersion`, `AIUsageLog`, versioned JSON evaluation schema + validation + retry, evaluation of stored submissions against the four criteria with band **estimates**, sentence feedback → Mistake Bank, criterion skills updated, revision workflow, daily budgets. Task 1 criteria are supported by the schema; Task 1 prompts arrive with the visuals in Phase 3 |
| **3 Paragraph Lab & Sentence Gym** (done) | AI-marked open production (vocabulary/collocation/phrase sentences, sentence combining, paragraphs) with rubrics and server-computed scores; Paragraph Lab with a guided mode; Task 1 visuals generated from defined data (Recharts) for line, bar, pie, table, process, map and mixed; Task 1 evaluation against the same data; phrase library; collocation SRS; plan `v2` |
| **4 Analytics & curriculum** (done) | 13-week curriculum with week focus and carried-over remediation; checkpoints at days 30/60/90 (diagnostic retest + mock exam) with a comparison table; 60-minute mock exams with a weighted estimate; weekly reports with bilingual recommendations; progress charts (criterion bands, minutes, accuracy, mistakes) and skill table; language-mode suggestion; plan `v3` |
| 5 Multi-student | Admin, sign-up/invite, per-student content assignment |

## 8. Phase 1 — acceptance criteria

1. Unauthenticated requests to app pages redirect to `/login`. A wrong password shows a generic error, and the 6th failure within 15 minutes is blocked.
2. Completing the diagnostic persists every attempt, sets provisional `StudentSkill` states (capped at `DEVELOPING`), keeps the IELTS criteria `NOT_ASSESSED` and stores the writing sample.
3. A practice answer is marked on the server. Wrong answers create or aggregate a Mistake, and the explanation respects the language mode.
4. A vocabulary review updates `dueAt` according to the SRS rules, and AGAIN brings the card back tomorrow.
5. The daily plan is persisted once per day, totals ≤ 90 minutes, and gives a reason for every item. Completing the linked session marks the item done.
6. Student B cannot read or write student A's sessions (integration test).
7. Typecheck, lint, unit, integration and E2E tests pass.

## 8b. Phase 2 — acceptance criteria

1. A stored submission can be evaluated once; concurrent or repeated requests do not create a second evaluation.
2. Invalid model output is retried once, then fails with a controlled message, releases the claim and stores nothing.
3. Quotes are verified against the student's text; bands are validated and the overall band is computed on the server.
4. Errors become Mistake Bank occurrences linked to the submission; style suggestions do not; criterion skills gain one observation each.
5. The revision check records a verdict, and only the first fix per item counts toward the pattern.
6. Daily budgets and ownership are enforced (integration tests). The E2E journey covers evaluate → feedback → revise with the fake provider.

## 8c. Phase 3 — acceptance criteria

1. Every Task 1 prompt renders its visual from its own data; the submission stores the snapshot and the examiner request contains the same data; Task 1 evaluations update Task Achievement, not Task Response.
2. An open answer that fails the pre-check is rejected without an AI call or stored data. A marked answer stores a server-computed score, feeds the skill profile, and verified errors become Mistake Bank occurrences linked to the attempt.
3. Model answers are never sent before an attempt (integration test inspects the DTO).
4. Malformed output is retried once; refusals/outages and repeated failures store nothing; the daily budget is enforced.
5. Collocation SRS schedules on the server, caps new cards, and rejects ratings the verdict does not allow.
6. Plan v2 never exceeds the budget; Sentence Gym and Paragraph Lab appear only when AI is configured and the rules above are met; plan blocks complete at their target; another student's plan item is refused.
7. Typecheck, lint, unit, integration and E2E pass (E2E covers Task 1 visual, collocation SRS, Sentence Gym and Paragraph Lab with the fake provider).

## 8d. Phase 4 — acceptance criteria

1. The programme starts on the diagnostic day; before it there are no weeks, reports or checkpoints.
2. Checkpoint day plans the retest (30) and the mock (60) within the budget; smaller budgets never exceed the limit and skip the mock if it does not fit.
3. Checkpoint answers stay hidden until the retest ends; the comparison uses the same items as the diagnostic and states the practice effect.
4. A mock exam has a server deadline, stores two `MOCK` submissions (Task 1 with its visual snapshot), cannot be submitted twice, records overtime, and its estimate appears only after both evaluations.
5. Weekly reports are traceable to stored data, snapshotted after the week ends, and refuse weeks that have not started or another student's data.
6. The language mode changes only when the student accepts a suggestion.
7. Typecheck, lint, unit, integration and E2E pass (E2E covers the week card, progress page, weekly report, checkpoint notice and a full mock exam with evaluation).

## 9. Known limitations

- AI bands are estimates from one model and are not yet calibrated against essays scored by qualified IELTS examiners (planned: a curated calibration set + eval). Open-production rubric ratings come from the same single model and are not yet calibrated either.
- An evaluation runs inside the server action (up to about a minute); there is no background queue yet.
- The content set is small (30 vocabulary items, 30 collocations, 34 phrases, 74 exercises: 30 diagnostic and 44 practice, 22 open tasks, plus 12 writing prompts: 5 Task 2 and 7 Task 1). Practice sessions can therefore be shorter than their planned minutes until more content is added. The content was written for this project and still needs review by a qualified IELTS teacher.
- Diagnostic estimates are provisional and based on few items. The UI says so.
- Task 1 places and figures are fictional practice data. Maps are schematic block plans, not drawn maps. The diagnostic is still Task 2 only.
- Without an API key, AI marking works only through manual copy-and-paste. This is slower, and its results are self-reported.
- Checkpoints reuse the diagnostic's closed items for comparability, so part of the improvement can be familiarity. Parallel item sets are future content work.
- The curriculum weeks set emphasis through priorities and prompt choice; there are no separate lesson pages yet. Weeks with few matching prompts or exercises fall back to the general pool.
- Mock-exam Task 2 prompts: 6 (one per question type); Task 1 prompts are shared with practice. Mock estimates come from the same uncalibrated model.
