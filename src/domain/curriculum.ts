import type { SkillPriority } from "./priority";

/**
 * 90-day programme (Phase 4). Pure rules: which programme day and week it is, which skills are the
 * week's focus (plus weak earlier skills carried over: the calendar never forces a student forward
 * over a weak prerequisite), when checkpoints and mock exams are due, and the mock-exam band estimate.
 *
 * Planning bands, not promises: the weeks guide emphasis; the daily plan still follows the evidence.
 */

export type ProgrammePhase = "FOUNDATION" | "SENTENCE_PARAGRAPH" | "TASK_DEVELOPMENT" | "PERFORMANCE";
export type WritingTaskType = "TASK1" | "TASK2";

export interface CurriculumWeek {
  week: number;
  phase: ProgrammePhase;
  title: string;
  titleUz: string;
  objectives: string[];
  objectivesUz: string[];
  /** Skill codes this week emphasises. Empty with `adaptiveFocus` = chosen from the evidence. */
  focusSkills: string[];
  /** Weeks 11–12: focus the student's weakest measured skills instead of a fixed list. */
  adaptiveFocus: boolean;
  /** Preferred full-writing task this week; null = alternate. */
  writingTaskType: WritingTaskType | null;
  /** Preferred question types for practice prompts (in order). */
  questionTypes: string[];
  /** One mock exam this week (besides checkpoint mocks). */
  mockExam: boolean;
  /** Evidence that the week's objectives were met (shown to the student). */
  evidence: string;
}

export const PROGRAMME = {
  version: "curriculum-v1",
  days: 90,
  weeks: 13,
  checkpointDays: [30, 60, 90] as const,
  /** Earlier focus skill carried over when it has at least this evidence and a recent mean below this. */
  remediationMinEvidence: 5,
  remediationMaxMean: 0.6,
  maxCarriedOver: 2,
  /** Added to the priority score (0..1) of this week's focus skills. */
  focusBonus: 0.15,
  mockMinutes: 60,
  checkpointTestMinutes: 30,
} as const;

/** Calendar difference in whole days between two local YYYY-MM-DD dates (b − a). */
export function dayDiff(a: string, b: string): number {
  const toUtc = (d: string) => {
    const [y, m, day] = d.split("-").map(Number);
    return Date.UTC(y, m - 1, day);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/** Add whole days to a local YYYY-MM-DD date. */
export function addLocalDays(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
}

/** Programme day: day 1 is the local day the diagnostic was completed. Null before the diagnostic. */
export function programmeDay(startDay: string | null, today: string): number | null {
  if (!startDay) return null;
  return Math.max(1, dayDiff(startDay, today) + 1);
}

/** Week 1 = days 1–7 … week 13 = days 85–90 (and every later day). */
export function weekOfDay(day: number): number {
  return Math.min(PROGRAMME.weeks, Math.floor((Math.max(1, day) - 1) / 7) + 1);
}

/** Local first and last day of a programme week. */
export function weekWindow(startDay: string, week: number): { startDay: string; endDay: string } {
  const first = (week - 1) * 7;
  return { startDay: addLocalDays(startDay, first), endDay: addLocalDays(startDay, first + 6) };
}

export function phaseOfDay(day: number): ProgrammePhase {
  if (day <= 20) return "FOUNDATION";
  if (day <= 40) return "SENTENCE_PARAGRAPH";
  if (day <= 65) return "TASK_DEVELOPMENT";
  return "PERFORMANCE";
}

export interface SkillEvidence {
  skillCode: string;
  evidenceCount: number;
  recentMean: number | null;
  /** IELTS criteria and other non-practice skills cannot be targeted by the plan directly. */
  practiceEnabled: boolean;
}

export interface WeekFocus {
  /** Practice skills to emphasise this week, in order. */
  skills: string[];
  /** The subset carried over from earlier weeks because the evidence shows they are still weak. */
  carriedOver: string[];
}

const isWeak = (e: SkillEvidence | undefined) =>
  Boolean(
    e &&
      e.evidenceCount >= PROGRAMME.remediationMinEvidence &&
      e.recentMean !== null &&
      e.recentMean < PROGRAMME.remediationMaxMean,
  );

/**
 * The week's focus skills plus up to two weak skills from earlier weeks (remediation before moving on).
 * Adaptive weeks pick the weakest measured practice skills; with no evidence they fall back to none
 * (never infer weakness from missing data).
 */
export function weekFocus(weeks: CurriculumWeek[], week: number, evidence: SkillEvidence[]): WeekFocus {
  const byCode = new Map(evidence.map((e) => [e.skillCode, e]));
  const current = weeks.find((w) => w.week === week);
  if (!current) return { skills: [], carriedOver: [] };

  let base = current.focusSkills;
  if (current.adaptiveFocus) {
    base = evidence
      .filter((e) => e.practiceEnabled && e.evidenceCount >= PROGRAMME.remediationMinEvidence && e.recentMean !== null)
      .sort((a, b) => a.recentMean! - b.recentMean! || a.skillCode.localeCompare(b.skillCode))
      .slice(0, 2)
      .map((e) => e.skillCode);
  }
  const earlier = weeks
    .filter((w) => w.week < week)
    .flatMap((w) => w.focusSkills)
    .filter((code, i, all) => all.indexOf(code) === i && !base.includes(code));
  const carriedOver = earlier
    .filter((code) => byCode.get(code)?.practiceEnabled && isWeak(byCode.get(code)))
    .sort((a, b) => byCode.get(a)!.recentMean! - byCode.get(b)!.recentMean!)
    .slice(0, PROGRAMME.maxCarriedOver);
  return { skills: [...base, ...carriedOver], carriedOver };
}

/** Raise this week's focus skills in a ranked priority list, with the reason saying why. */
export function applyWeekFocus(priorities: SkillPriority[], focus: WeekFocus, weekTitle: string): SkillPriority[] {
  return priorities
    .map((p) => {
      if (!focus.skills.includes(p.skillCode)) return p;
      const carried = focus.carriedOver.includes(p.skillCode);
      return {
        ...p,
        score: Math.min(1, p.score + PROGRAMME.focusBonus),
        reason: carried
          ? `Still below 60% in recent practice, so it stays in focus before moving on. ${p.reason}`
          : `This week's focus (${weekTitle}). ${p.reason}`,
        reasonUz: carried
          ? `So'nggi mashqlarda hali 60% dan past, shuning uchun keyingisiga o'tishdan oldin diqqat markazida qoladi. ${p.reasonUz}`
          : `Shu haftaning asosiy mavzusi. ${p.reasonUz}`,
      };
    })
    .sort((a, b) => b.score - a.score || a.skillCode.localeCompare(b.skillCode));
}

/** The first checkpoint (1–3) that is due and not finished, or null. */
export function checkpointDue(day: number | null, completed: number[]): number | null {
  if (day === null) return null;
  for (let i = 0; i < PROGRAMME.checkpointDays.length; i++) {
    if (day >= PROGRAMME.checkpointDays[i] && !completed.includes(i + 1)) return i + 1;
  }
  return null;
}

/**
 * A mock exam is due when the current week asks for one (or a checkpoint is in progress) and none was
 * submitted this week, and the daily budget can hold 60 minutes.
 */
export function mockExamDue(input: {
  day: number | null;
  week: CurriculumWeek | undefined;
  checkpointNeedsMock: boolean;
  mocksSubmittedThisWeek: number;
  budgetMinutes: number;
}): boolean {
  if (input.day === null || input.budgetMinutes < PROGRAMME.mockMinutes) return false;
  if (input.checkpointNeedsMock) return true;
  return Boolean(input.week?.mockExam) && input.mocksSubmittedThisWeek === 0;
}

/**
 * Estimated writing band for a mock exam. Task 2 counts twice as much as Task 1 (public IELTS
 * guidance); rounded to the nearest half band like the overall band. Null until both are evaluated.
 */
export function mockWritingBand(task1: number | null, task2: number | null): number | null {
  if (task1 === null || task2 === null) return null;
  const raw = (task1 + 2 * task2) / 3;
  const whole = Math.floor(raw);
  const frac = raw - whole;
  if (frac < 0.25) return whole;
  if (frac < 0.75) return whole + 0.5;
  return whole + 1;
}

/** Structural checks for the curriculum content (used by tests). */
export function curriculumIssues(weeks: CurriculumWeek[], knownSkills: Set<string>, questionTypes: Set<string>): string[] {
  const issues: string[] = [];
  if (weeks.length !== PROGRAMME.weeks) issues.push(`expected ${PROGRAMME.weeks} weeks, got ${weeks.length}`);
  weeks.forEach((w, i) => {
    if (w.week !== i + 1) issues.push(`week ${i + 1} is numbered ${w.week}`);
    if (w.phase !== phaseOfDay((w.week - 1) * 7 + 1)) issues.push(`week ${w.week} phase ${w.phase} does not match its first day`);
    if (!w.adaptiveFocus && w.focusSkills.length === 0) issues.push(`week ${w.week} has no focus skills`);
    for (const s of w.focusSkills) if (!knownSkills.has(s)) issues.push(`week ${w.week}: unknown skill ${s}`);
    for (const q of w.questionTypes) if (!questionTypes.has(q)) issues.push(`week ${w.week}: unknown question type ${q}`);
    if (w.objectives.length === 0 || w.objectives.length !== w.objectivesUz.length) issues.push(`week ${w.week}: objectives missing or untranslated`);
  });
  return issues;
}
