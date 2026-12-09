import type { Db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { localDay } from "@/domain/dates";
import { addLocalDays, dayDiff, mockWritingBand, PROGRAMME, weekOfDay, weekWindow } from "@/domain/curriculum";
import { buildWeeklyReport, REPORT_POLICY, type WeekStats, type WeeklyReportData } from "@/domain/weekly-report";
import { curriculumWeek, getProgramme, type ProgrammeStatus } from "./programme";
import { ServiceError, type StudentCtx } from "./types";

/**
 * Weekly reports and progress series (Phase 4). Everything is computed from stored evidence, grouped
 * by the student's local day. Finished weeks are snapshotted once (WeeklyReport) so a report does not
 * drift; the current week is computed live ("so far").
 */

/** UTC instants that safely cover a local-day window in any time zone; rows are then filtered by local day. */
function coarseRange(startDay: string, endDay: string) {
  return {
    gte: new Date(Date.parse(`${startDay}T00:00:00Z`) - 15 * 3_600_000),
    lte: new Date(Date.parse(`${endDay}T23:59:59Z`) + 15 * 3_600_000),
  };
}

interface Evidence {
  tz: string;
  startDay: string;
  endDay: string;
  plans: { planDate: string; items: { minutes: number; status: string }[] }[];
  attempts: { createdAt: Date; isCorrect: boolean }[];
  vocab: { reviewedAt: Date; quality: string }[];
  colls: { reviewedAt: Date; quality: string }[];
  open: { createdAt: Date; score: number }[];
  writing: { createdAt: Date }[];
  evaluations: { createdAt: Date; overallBand: Prisma.Decimal; submission: { taskType: "TASK1" | "TASK2"; context: string } }[];
  occurrences: { occurredAt: Date; mistake: { patternKey: string; title: string } }[];
  mistakesFirstSeen: { firstSeenAt: Date }[];
  mocks: {
    submittedAt: Date | null;
    task1Submission: { evaluation: { overallBand: Prisma.Decimal } | null } | null;
    task2Submission: { evaluation: { overallBand: Prisma.Decimal } | null } | null;
  }[];
  history: { recordedAt: Date; proficiency: number; studentSkill: { skill: { code: string; name: string; nameUz: string; sortOrder: number } } }[];
}

/** Load every piece of evidence between two local days (inclusive) in a few queries. */
async function loadEvidence(db: Db, student: StudentCtx, startDay: string, endDay: string, historyFromStart = false): Promise<Evidence> {
  const range = coarseRange(startDay, endDay);
  const sid = student.id;
  const [plans, attempts, vocab, colls, open, writing, evaluations, occurrences, mistakesFirstSeen, mocks, history] = await Promise.all([
    db.dailyPlan.findMany({ where: { studentId: sid, planDate: { gte: startDay, lte: endDay } }, select: { planDate: true, items: { select: { minutes: true, status: true } } } }),
    db.exerciseAttempt.findMany({ where: { studentId: sid, createdAt: range }, select: { createdAt: true, isCorrect: true } }),
    db.vocabularyReview.findMany({ where: { studentVocabulary: { studentId: sid }, reviewedAt: range }, select: { reviewedAt: true, quality: true } }),
    db.collocationReview.findMany({ where: { studentCollocation: { studentId: sid }, reviewedAt: range }, select: { reviewedAt: true, quality: true } }),
    db.openTaskAttempt.findMany({ where: { studentId: sid, createdAt: range }, select: { createdAt: true, score: true } }),
    db.writingSubmission.findMany({ where: { studentId: sid, createdAt: range }, select: { createdAt: true } }),
    db.writingEvaluation.findMany({
      where: { studentId: sid, createdAt: range },
      select: { createdAt: true, overallBand: true, submission: { select: { taskType: true, context: true } } },
    }),
    db.mistakeOccurrence.findMany({ where: { mistake: { studentId: sid }, occurredAt: range }, select: { occurredAt: true, mistake: { select: { patternKey: true, title: true } } } }),
    db.mistake.findMany({ where: { studentId: sid, firstSeenAt: range }, select: { firstSeenAt: true } }),
    db.mockExam.findMany({
      where: { studentId: sid, status: "SUBMITTED", submittedAt: range },
      select: {
        submittedAt: true,
        task1Submission: { select: { evaluation: { select: { overallBand: true } } } },
        task2Submission: { select: { evaluation: { select: { overallBand: true } } } },
      },
    }),
    db.studentSkillHistory.findMany({
      where: { studentSkill: { studentId: sid }, recordedAt: historyFromStart ? { lte: range.lte } : range },
      orderBy: { recordedAt: "asc" },
      select: { recordedAt: true, proficiency: true, studentSkill: { select: { skill: { select: { code: true, name: true, nameUz: true, sortOrder: true } } } } },
    }),
  ]);
  return { tz: student.timezone, startDay, endDay, plans, attempts, vocab, colls, open, writing, evaluations, occurrences, mistakesFirstSeen, mocks, history };
}

const RECALLED = new Set(["DIFFICULT", "GOOD", "EASY"]);

function statsFor(ev: Evidence, startDay: string, endDay: string): Omit<WeekStats, "week" | "daysElapsed" | "focusTitle" | "nextWeekTitle"> {
  const day = (d: Date) => localDay(d, ev.tz);
  const inWin = (d: Date) => {
    const l = day(d);
    return l >= startDay && l <= endDay;
  };
  const plans = ev.plans.filter((p) => p.planDate >= startDay && p.planDate <= endDay);
  const items = plans.flatMap((p) => p.items);
  const attempts = ev.attempts.filter((a) => inWin(a.createdAt));
  const vocab = ev.vocab.filter((r) => inWin(r.reviewedAt));
  const colls = ev.colls.filter((r) => inWin(r.reviewedAt));
  const open = ev.open.filter((a) => inWin(a.createdAt));
  const writing = ev.writing.filter((w) => inWin(w.createdAt));
  const evaluations = ev.evaluations.filter((e) => inWin(e.createdAt));
  const occ = ev.occurrences.filter((o) => inWin(o.occurredAt));
  const mocks = ev.mocks.filter((m) => m.submittedAt && inWin(m.submittedAt));

  const active = new Set(
    [...attempts.map((a) => a.createdAt), ...vocab.map((r) => r.reviewedAt), ...colls.map((r) => r.reviewedAt), ...open.map((a) => a.createdAt), ...writing.map((w) => w.createdAt)].map(day),
  );

  const byPattern = new Map<string, { patternKey: string; title: string; count: number }>();
  for (const o of occ) {
    const row = byPattern.get(o.mistake.patternKey) ?? { patternKey: o.mistake.patternKey, title: o.mistake.title, count: 0 };
    row.count += 1;
    byPattern.set(o.mistake.patternKey, row);
  }

  // Skill proficiency at the start (last record before the window) and the end (last record inside it).
  const skills = new Map<string, { code: string; name: string; nameUz: string; order: number; before: number | null; after: number | null; evidenceAdded: number }>();
  for (const h of ev.history) {
    const s = h.studentSkill.skill;
    const l = day(h.recordedAt);
    if (l > endDay) continue;
    const row = skills.get(s.code) ?? { code: s.code, name: s.name, nameUz: s.nameUz, order: s.sortOrder, before: null, after: null, evidenceAdded: 0 };
    if (l < startDay) row.before = h.proficiency;
    else row.evidenceAdded += 1;
    row.after = h.proficiency;
    skills.set(s.code, row);
  }

  return {
    startDay,
    endDay,
    plan: {
      plannedMinutes: items.reduce((a, i) => a + i.minutes, 0),
      doneMinutes: items.filter((i) => i.status === "DONE").reduce((a, i) => a + i.minutes, 0),
      itemsPlanned: items.length,
      itemsDone: items.filter((i) => i.status === "DONE").length,
    },
    activeDays: active.size,
    closed: { attempts: attempts.length, correct: attempts.filter((a) => a.isCorrect).length },
    vocab: { reviews: vocab.length, recalled: vocab.filter((r) => RECALLED.has(r.quality)).length },
    collocations: { reviews: colls.length, recalled: colls.filter((r) => RECALLED.has(r.quality)).length },
    open: { attempts: open.length, meanScore: open.length ? open.reduce((a, o) => a + o.score, 0) / open.length : null },
    writing: {
      submissions: writing.length,
      evaluations: evaluations
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((e) => ({ day: day(e.createdAt), taskType: e.submission.taskType, overall: Number(e.overallBand), context: e.submission.context })),
    },
    mocks: {
      submitted: mocks.length,
      bands: mocks
        .map((m) =>
          mockWritingBand(
            m.task1Submission?.evaluation ? Number(m.task1Submission.evaluation.overallBand) : null,
            m.task2Submission?.evaluation ? Number(m.task2Submission.evaluation.overallBand) : null,
          ),
        )
        .filter((b): b is number => b !== null),
    },
    skills: [...skills.values()]
      .filter((s) => s.evidenceAdded > 0)
      .sort((a, b) => a.order - b.order)
      .map((s) => ({ code: s.code, name: s.name, nameUz: s.nameUz, before: s.before, after: s.after, evidenceAdded: s.evidenceAdded })),
    mistakes: {
      occurrences: occ.length,
      top: [...byPattern.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title)).slice(0, 3),
      newPatterns: ev.mistakesFirstSeen.filter((m) => inWin(m.firstSeenAt)).length,
    },
  };
}

export interface WeekSummary {
  week: number;
  startDay: string;
  endDay: string;
  title: string;
  status: "finished" | "current" | "upcoming";
}

export function programmeWeeks(programme: ProgrammeStatus): WeekSummary[] {
  return Array.from({ length: PROGRAMME.weeks }, (_, i) => {
    const week = i + 1;
    const w = weekWindow(programme.startDay, week);
    // Week 13 also covers any days after day 90.
    const endDay = week === PROGRAMME.weeks && programme.today > w.endDay ? programme.today : w.endDay;
    return {
      week,
      startDay: w.startDay,
      endDay,
      title: curriculumWeek(week).title,
      status: programme.today > endDay ? "finished" : programme.today >= w.startDay ? "current" : "upcoming",
    };
  });
}

/** The report for one programme week: a stored snapshot for finished weeks, live for the current one. */
export async function getWeeklyReport(db: Db, student: StudentCtx, week: number, now = new Date()): Promise<{ data: WeeklyReportData; live: boolean }> {
  const programme = await getProgramme(db, student, now);
  if (!programme) throw new ServiceError("NOT_FOUND", "Reports start after the diagnostic.");
  const summary = programmeWeeks(programme).find((w) => w.week === week);
  if (!summary || summary.status === "upcoming") throw new ServiceError("NOT_FOUND", "This week has not started yet.");

  const finished = summary.status === "finished";
  if (finished) {
    const stored = await db.weeklyReport.findUnique({ where: { studentId_weekNumber: { studentId: student.id, weekNumber: week } } });
    if (stored && stored.policyVersion === REPORT_POLICY.version) return { data: stored.data as unknown as WeeklyReportData, live: false };
  }

  const ev = await loadEvidence(db, student, summary.startDay, summary.endDay, true);
  const data = buildWeeklyReport({
    week,
    daysElapsed: finished ? 7 : Math.min(7, dayDiff(summary.startDay, programme.today) + 1),
    focusTitle: summary.title,
    nextWeekTitle: week < PROGRAMME.weeks ? curriculumWeek(week + 1).title : null,
    ...statsFor(ev, summary.startDay, summary.endDay),
  });
  if (finished) {
    const json = JSON.parse(JSON.stringify(data)) as Prisma.InputJsonValue;
    await db.weeklyReport.upsert({
      where: { studentId_weekNumber: { studentId: student.id, weekNumber: week } },
      create: { studentId: student.id, weekNumber: week, startDay: summary.startDay, endDay: summary.endDay, policyVersion: REPORT_POLICY.version, data: json, generatedAt: now },
      update: { policyVersion: REPORT_POLICY.version, data: json, generatedAt: now },
    });
  }
  return { data, live: !finished };
}

// ───────────── Progress series (charts) ─────────────

export interface ProgressSeries {
  evaluations: { n: number; day: string; taskType: "TASK1" | "TASK2"; context: string; task: number; coherence: number; lexical: number; grammar: number; overall: number }[];
  weeks: { week: number; label: string; plannedMinutes: number; doneMinutes: number; closedAccuracy: number | null; closedAttempts: number; mistakes: number }[];
  skills: { code: string; name: string; category: string; baseline: number | null; current: number | null; evidenceCount: number; state: string }[];
}

export async function getProgressSeries(db: Db, student: StudentCtx, now = new Date()): Promise<ProgressSeries> {
  const programme = await getProgramme(db, student, now);
  const [evals, skills] = await Promise.all([
    db.writingEvaluation.findMany({
      where: { studentId: student.id },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true, overallBand: true, taskBand: true, coherenceBand: true, lexicalBand: true, grammarBand: true, submission: { select: { taskType: true, context: true } } },
    }),
    db.skill.findMany({
      orderBy: { sortOrder: "asc" },
      include: {
        studentSkills: {
          where: { studentId: student.id },
          include: { history: { orderBy: { recordedAt: "asc" }, take: 1, select: { proficiency: true } } },
        },
      },
    }),
  ]);

  let weeks: ProgressSeries["weeks"] = [];
  if (programme) {
    const all = programmeWeeks(programme).filter((w) => w.status !== "upcoming");
    if (all.length) {
      const ev = await loadEvidence(db, student, all[0].startDay, all[all.length - 1].endDay);
      weeks = all.map((w) => {
        const s = statsFor(ev, w.startDay, w.endDay);
        return {
          week: w.week,
          label: `W${w.week}`,
          plannedMinutes: s.plan.plannedMinutes,
          doneMinutes: s.plan.doneMinutes,
          closedAccuracy: s.closed.attempts ? s.closed.correct / s.closed.attempts : null,
          closedAttempts: s.closed.attempts,
          mistakes: s.mistakes.occurrences,
        };
      });
    }
  }

  return {
    evaluations: evals.map((e, i) => ({
      n: i + 1,
      day: localDay(e.createdAt, student.timezone),
      taskType: e.submission.taskType,
      context: e.submission.context,
      task: Number(e.taskBand),
      coherence: Number(e.coherenceBand),
      lexical: Number(e.lexicalBand),
      grammar: Number(e.grammarBand),
      overall: Number(e.overallBand),
    })),
    weeks,
    skills: skills.map((s) => {
      const st = s.studentSkills[0];
      return {
        code: s.code,
        name: s.name,
        category: s.category,
        baseline: st?.history[0]?.proficiency ?? null,
        current: st?.proficiency ?? null,
        evidenceCount: st?.evidenceCount ?? 0,
        state: st?.masteryState ?? "NOT_ASSESSED",
      };
    }),
  };
}

/** Helpers re-exported for pages. */
export { addLocalDays, weekOfDay };
