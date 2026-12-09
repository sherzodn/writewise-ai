# IELTS Writing Master

Salohiddin uchun shaxsiy IELTS Academic Writing murabbiyi: Salohiddin's personal IELTS Academic Writing coach. He starts at about B1–B2, is aiming for Band 7.5, and studies 90 minutes a day with Uzbek ⇄ English support.

- Architecture, data model, business rules and roadmap: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- QA reports: [`docs/QA-PHASE1.md`](docs/QA-PHASE1.md), [`docs/QA-PHASE2.md`](docs/QA-PHASE2.md)
- Development standards (Claude Code skills): [`.claude/skills/`](.claude/skills)

## Features (Phases 1–3)

- Sign-in with database sessions and login rate limiting
- Diagnostic assessment: 30 closed items plus a Task 2 writing sample. It gives provisional skill estimates and never invents IELTS bands.
- Adaptive daily plan: never more than the daily budget (90 minutes by default), with a reason in English and Uzbek for every item
- Grammar, collocation and sentence-construction practice, marked on the server with explanations
- Vocabulary spaced repetition with typed active recall (SM-2 style)
- Mistake Bank: recurring patterns with every individual occurrence and targeted review
- Timed writing practice
- AI Writing Examiner (Claude): estimated bands for the four IELTS criteria, verified quotes, sentence-level feedback in English and Uzbek, errors added to the Mistake Bank, and a revision workflow where the student rewrites each flagged passage himself
- Task 1 practice with visuals rendered from defined data (line, bar, pie, table, process, map, mixed); the AI examiner checks the report against the same data
- Sentence Gym: AI-marked original sentences with target words, collocations and academic phrases, plus sentence combining (rubric-based, score computed by the app)
- Paragraph Lab: one developed paragraph at a time, with an optional guided (step-by-step) mode
- Collocation spaced repetition and a phrase library grouped by function
- Language modes: Bilingual / English-dominant / English immersion

## Running locally

Requirements: Node 24+, Docker.

```bash
cp .env.example .env            # then change SEED_STUDENT_PASSWORD
docker compose up -d            # PostgreSQL 17 on localhost:5433
docker exec ielts-pg psql -U ielts -c "CREATE DATABASE ielts_test;"   # once, for tests
npm install                     # also runs prisma generate
npm run db:deploy               # apply migrations
npm run db:seed                 # load content + create Salohiddin's account
npm run dev                     # http://localhost:3000
```

Sign in with `SEED_STUDENT_EMAIL` / `SEED_STUDENT_PASSWORD` from `.env`.

**AI examiner:** set `ANTHROPIC_API_KEY` in `.env` (server-side only) and restart. The key also enables the AI-marked Sentence Gym and Paragraph Lab. Without it, writing is still saved, the page says the examiner is not configured, and the daily plan uses closed practice instead of the Gym/Lab. For an offline demo, set `LLM_PROVIDER="fake"` (deterministic sample feedback; refused in production). Tests and E2E always use the fake provider, so they make no paid API calls.

## Quality checks

```bash
npm run typecheck
npm run lint
npm test                  # unit tests (domain logic, content validation)
npm run test:integration  # services against a real PostgreSQL (TEST_DATABASE_URL, wiped on each run)
npm run test:e2e          # Playwright end-to-end (own dev server on :3100 in .next-e2e, against the test database; safe while `npm run dev` runs)
npm run test:all          # all of the above
```

## Project structure

```text
src/domain/          pure deterministic logic: SRS, mastery, priority, daily plan, evaluation, selection, AI-evaluation validation and band rules, Task 1 visual data, open-production rubric scoring, collocation recall
src/server/ai/       LLM provider abstraction (Anthropic, fake) and versioned examiner prompts
src/content/         versioned learning content + Zod schemas (validated at seed time and in tests)
src/server/          db client, auth, services (all queries scoped to the signed-in student)
src/app/             Next.js routes and thin server actions
src/components/      UI components
prisma/              schema, migrations, seed
tests/               unit, integration, e2e
```

Scores and levels in the app are learning estimates, not official IELTS results.
