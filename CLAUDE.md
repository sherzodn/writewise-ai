@AGENTS.md

# IELTS Writing Master: notes for Claude Code

- Development standards live in `.claude/skills/` (product-architect, ielts-curriculum-designer, ai-writing-examiner, adaptive-learning-engine, exercise-content-designer, claude-code-qa-reviewer). Follow them.
- Architecture, business rules and roadmap: `docs/ARCHITECTURE.md`. Update it when you change rules or the data model.
- Keep deterministic learning logic in `src/domain` (pure, unit-tested). Services in `src/server/services` take `(db, student, …)` and must scope every query to `student.id`.
- Never send answer keys to the client before an attempt; never infer proficiency from missing data; label all bands as estimates.
- Content changes go in `src/content/*` and must pass `loadContent()` validation (`npm test`), then `npm run db:seed`.
- Prisma 7: the client is generated to `src/generated/prisma` (`npx prisma generate`); config is in `prisma.config.ts`.
- Before reporting a phase as done, run `npm run test:all` (needs Docker Postgres up; see README).
