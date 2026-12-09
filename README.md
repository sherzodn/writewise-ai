# IELTS Writing Master

Salohiddin uchun shaxsiy IELTS Academic Writing murabbiyi: Salohiddin's personal IELTS Academic Writing coach. He starts at about B1–B2, is aiming for Band 7.5, and studies 90 minutes a day with Uzbek ⇄ English support.

- Architecture, data model, business rules and roadmap: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- Phase 1 QA report: [`docs/QA-PHASE1.md`](docs/QA-PHASE1.md)
- Development standards (Claude Code skills): [`.claude/skills/`](.claude/skills)

## Phase 1 features

- Sign-in with database sessions and login rate limiting
- Diagnostic assessment: 30 closed items plus a Task 2 writing sample. It gives provisional skill estimates and never invents IELTS bands.
- Adaptive daily plan: never more than the daily budget (90 minutes by default), with a reason in English and Uzbek for every item
- Grammar, collocation and sentence-construction practice, marked on the server with explanations
- Vocabulary spaced repetition with typed active recall (SM-2 style)
- Mistake Bank: recurring patterns with every individual occurrence and targeted review
- Timed writing practice (stored for AI evaluation in Phase 2)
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

## Quality checks

```bash
npm run typecheck
npm run lint
npm test                  # unit tests (domain logic, content validation)
npm run test:integration  # services against a real PostgreSQL (TEST_DATABASE_URL, wiped on each run)
npm run test:e2e          # Playwright end-to-end (dev server on :3100 against the test database)
npm run test:all          # all of the above
```

## Project structure

```text
src/domain/          pure deterministic logic: SRS, mastery, priority, daily plan, evaluation, selection
src/content/         versioned learning content + Zod schemas (validated at seed time and in tests)
src/server/          db client, auth, services (all queries scoped to the signed-in student)
src/app/             Next.js routes and thin server actions
src/components/      UI components
prisma/              schema, migrations, seed
tests/               unit, integration, e2e
```

Scores and levels in the app are learning estimates, not official IELTS results.
