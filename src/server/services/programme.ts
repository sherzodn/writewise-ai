import type { Db } from "@/server/db";
import { localDay } from "@/domain/dates";
import { recentMean } from "@/domain/mastery";
import {
  checkpointDue,
  phaseOfDay,
  programmeDay,
  PROGRAMME,
  weekFocus,
  weekOfDay,
  weekWindow,
  type CurriculumWeek,
  type WeekFocus,
} from "@/domain/curriculum";
import { CURRICULUM } from "@/content/curriculum";
import type { StudentCtx } from "./types";

export interface ProgrammeStatus {
  startDay: string;
  today: string;
  day: number;
  week: number;
  weekDef: CurriculumWeek;
  nextWeek: CurriculumWeek | null;
  phase: ReturnType<typeof phaseOfDay>;
  focus: WeekFocus;
  /** Skill names for the focus list, in order. */
  focusNames: { code: string; name: string; nameUz: string; carriedOver: boolean }[];
  window: { startDay: string; endDay: string };
  /** Checkpoints whose closed retest is finished. */
  completedCheckpoints: number[];
  /** Due checkpoint number (1–3) whose closed retest is not finished, or null. */
  checkpointDue: number | null;
  /** A started checkpoint (closed retest done) still waiting for its mock exam. */
  checkpointAwaitingMock: number | null;
  nextCheckpointDay: number | null;
  finished: boolean;
}

export function curriculumWeek(week: number): CurriculumWeek {
  return CURRICULUM[Math.min(CURRICULUM.length, Math.max(1, week)) - 1];
}

/** Where the student is in the 90-day programme, or null before the diagnostic (day 1 = diagnostic day). */
export async function getProgramme(db: Db, student: StudentCtx, now = new Date()): Promise<ProgrammeStatus | null> {
  if (!student.diagnosticCompletedAt) return null;
  const startDay = localDay(student.diagnosticCompletedAt, student.timezone);
  const today = localDay(now, student.timezone);
  const day = programmeDay(startDay, today)!;
  const week = weekOfDay(day);

  const [skills, checkpoints] = await Promise.all([
    db.skill.findMany({
      orderBy: { sortOrder: "asc" },
      include: { studentSkills: { where: { studentId: student.id }, select: { evidenceCount: true, recentScores: true } } },
    }),
    db.checkpoint.findMany({ where: { studentId: student.id }, include: { mockExam: { select: { status: true } } } }),
  ]);
  const evidence = skills.map((s) => {
    const st = s.studentSkills[0];
    return {
      skillCode: s.code,
      evidenceCount: st?.evidenceCount ?? 0,
      recentMean: st ? recentMean(st.recentScores) : null,
      practiceEnabled: s.practiceEnabled,
    };
  });
  const focus = weekFocus(CURRICULUM, week, evidence);
  const skillByCode = new Map(skills.map((s) => [s.code, s]));
  const completed = checkpoints.filter((c) => c.completedAt).map((c) => c.number);
  const awaiting = checkpoints
    .filter((c) => c.completedAt && (!c.mockExam || c.mockExam.status !== "SUBMITTED"))
    .sort((a, b) => b.number - a.number)[0];

  return {
    startDay,
    today,
    day,
    week,
    weekDef: curriculumWeek(week),
    nextWeek: week < CURRICULUM.length ? curriculumWeek(week + 1) : null,
    phase: phaseOfDay(day),
    focus,
    focusNames: focus.skills
      .map((code) => skillByCode.get(code))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map((s) => ({ code: s.code, name: s.name, nameUz: s.nameUz, carriedOver: focus.carriedOver.includes(s.code) })),
    window: weekWindow(startDay, week),
    completedCheckpoints: completed,
    checkpointDue: checkpointDue(day, completed),
    checkpointAwaitingMock: awaiting?.number ?? null,
    nextCheckpointDay: PROGRAMME.checkpointDays.find((d, i) => !completed.includes(i + 1) && d >= day) ?? null,
    finished: day > PROGRAMME.days,
  };
}
