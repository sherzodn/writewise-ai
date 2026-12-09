# QA report: Phase 4 (Analytics & curriculum)

Date: 2026-12-09 · Reviewer: Claude Code (claude-code-qa-reviewer standards)

## Scope

- 13-week curriculum (`src/content/curriculum.ts`) and programme logic (`src/domain/curriculum.ts`, `src/server/services/programme.ts`): week focus, carried-over remediation, adaptive weeks, writing-prompt preference.
- Checkpoints at days 30/60/90 (`src/server/services/checkpoints.ts`, `/checkpoint`): closed retest on the diagnostic items plus a mock exam, with a comparison table.
- Mock exam (`src/server/services/mock-exam.ts`, `/mock`, `/mock/[id]`): 60-minute server deadline, Task 1 with visual and a mock-only Task 2, weighted estimate.
- Weekly reports (`src/domain/weekly-report.ts`, `src/server/services/reports.ts`, `/progress/week/[n]`): live current week, immutable snapshots of finished weeks.
- Progress charts and skill table (`src/components/progress-charts.tsx`, `/progress`).
- Language-mode suggestion (`src/domain/language-mode.ts`, dashboard card).
- Daily plan `v3` with fixed assessment blocks.

## Checks

| Area | Result |
|---|---|
| Typecheck, lint | Pass (0 errors, 0 warnings) |
| Unit tests | 113 passed (20 new in `tests/unit/phase4-domain.test.ts`) |
| Integration tests | 49 passed (10 new in `tests/integration/phase4.test.ts`) |
| E2E (Playwright, desktop + mobile) | 6 passed; the new Phase 4 journey covers the week card, progress page, week report, checkpoint notice and a full mock exam with both evaluations |
| Production build | Pass |
| Visual review | Progress page, band chart, weekly report and mock pages were checked in screenshots. Fixed: overlapping end labels when criteria have equal bands, legend order and colour (it now uses the text colour), and small-sample percentages (now "too few to judge"). |

## Educational correctness

- Calendar weeks are planning stages: no date is tied to a band, and the UI says so.
- A weak earlier skill (≥ 5 answers, < 60%) stays in focus, so the calendar never pushes the student past a prerequisite. Adaptive weeks with no evidence choose nothing.
- Checkpoints reuse the diagnostic items for comparability. The page mentions the practice effect.
- The mock estimate weights Task 2 twice, as in the official scoring, and is labelled an estimate. It appears only after both tasks are evaluated.
- Weekly recommendations call a skill weak only with ≥ 3 answers that week, and every number traces to stored records.
- The language mode is only suggested; the student decides.

## Security

- Every new query is scoped to `student.id`. Tests check that other students get NOT_FOUND for mock views, mock submits, plan items and weekly reports.
- Checkpoint answers are withheld until the retest is finished (tested on DTOs).
- Mock submission is claimed atomically; a double submit returns CONFLICT. The deadline is enforced on the server, not only by the client timer.

## Known gaps

- There are only 6 mock Task 2 prompts and no parallel checkpoint item sets.
- No separate lesson pages per week. The weeks steer priorities and prompt choice.
- Bands remain uncalibrated single-model estimates.
