import { Prisma } from "@/generated/prisma/client";
import type { Exercise, SessionKind } from "@/generated/prisma/client";
import { AnswerKeySchema, evaluateResponse, responseToText, type ExerciseResponse } from "@/domain/evaluate";
import { exercisesForMinutes } from "@/domain/daily-plan";
import { localDay } from "@/domain/dates";
import { selectExercises } from "@/domain/selection";
import type { Db } from "@/server/db";
import { getActivePatterns, recordMistake, recordPatternSuccess } from "./mistakes";
import { recordSkillObservation } from "./skills";
import { ServiceError, type StudentCtx, type Tx } from "./types";

// ───────────── DTOs (never contain answer keys before an attempt) ─────────────

export interface ExerciseDTO {
  id: string;
  type: Exercise["type"];
  skillName: string;
  cefr: string;
  instructions: string;
  instructionsUz: string | null;
  prompt: string;
  options: string[] | null;
}

export interface FeedbackDTO {
  isCorrect: boolean;
  yourAnswer: string;
  correctAnswer: string;
  explanation: string;
  explanationUz: string | null;
  /** Why the option the student chose is wrong (MC only). */
  choiceNote: string | null;
}

export interface SessionItemDTO {
  exercise: ExerciseDTO;
  answered: boolean;
  /** Null until answered, and withheld during an unfinished diagnostic (keeps the baseline honest). */
  feedback: FeedbackDTO | null;
}

export interface SessionViewDTO {
  id: string;
  kind: SessionKind;
  title: string;
  completed: boolean;
  items: SessionItemDTO[];
}

type ExerciseWithSkill = Exercise & { skill: { name: string; id: string } };

const showUz = (s: StudentCtx) => s.languageMode !== "IMMERSION";

function toExerciseDTO(ex: ExerciseWithSkill, student: StudentCtx): ExerciseDTO {
  return {
    id: ex.id,
    type: ex.type,
    skillName: ex.skill.name,
    cefr: ex.cefr,
    instructions: ex.instructions,
    instructionsUz: showUz(student) ? ex.instructionsUz : null,
    prompt: ex.prompt,
    options: (ex.options as string[] | null) ?? null,
  };
}

function toFeedbackDTO(ex: Exercise, response: ExerciseResponse, isCorrect: boolean, student: StudentCtx): FeedbackDTO {
  const options = (ex.options as string[] | null) ?? null;
  const key = AnswerKeySchema.parse(ex.answer);
  const correctAnswer = "correctIndex" in key ? options![key.correctIndex] : key.accepted[0];
  const rationale = (ex.distractorRationale as string[] | null) ?? null;
  const choiceNote =
    !isCorrect && "choiceIndex" in response && rationale ? (rationale[response.choiceIndex] ?? null) : null;
  return {
    isCorrect,
    yourAnswer: responseToText(response, options),
    correctAnswer,
    explanation: ex.explanation,
    explanationUz: showUz(student) ? ex.explanationUz : null,
    choiceNote,
  };
}

// ───────────── Session lifecycle ─────────────

export type PracticeTarget = { kind: "skill"; skillCode: string } | { kind: "pattern"; patternKey: string };

async function assertPlanItemOwned(db: Db | Tx, studentId: string, planItemId: string) {
  const item = await db.dailyPlanItem.findFirst({ where: { id: planItemId, plan: { studentId } } });
  if (!item) throw new ServiceError("NOT_FOUND", "Plan item not found");
  return item;
}

export async function startPracticeSession(
  db: Db,
  student: StudentCtx,
  input: { target: PracticeTarget; planItemId?: string },
  now = new Date(),
): Promise<string> {
  const planItem = input.planItemId ? await assertPlanItemOwned(db, student.id, input.planItemId) : null;

  // Resume an unfinished session for the same plan item instead of creating duplicates.
  if (planItem) {
    const open = await db.studySession.findFirst({
      where: { studentId: student.id, dailyPlanItemId: planItem.id, completedAt: null },
    });
    if (open) return open.id;
  }

  let pool: Exercise[];
  let kind: SessionKind;
  let skillId: string | null = null;
  let patternKey: string | null = null;

  if (input.target.kind === "skill") {
    const skill = await db.skill.findUnique({ where: { code: input.target.skillCode } });
    if (!skill || !skill.practiceEnabled || skill.category === "VOCABULARY") {
      throw new ServiceError("INVALID", "This skill has no practice exercises");
    }
    kind = "PRACTICE";
    skillId = skill.id;
    pool = await db.exercise.findMany({ where: { skillId: skill.id, isDiagnostic: false } });
  } else {
    const mistake = await db.mistake.findUnique({
      where: { studentId_patternKey: { studentId: student.id, patternKey: input.target.patternKey } },
    });
    if (!mistake) throw new ServiceError("NOT_FOUND", "Mistake pattern not found");
    kind = "MISTAKE_REVIEW";
    patternKey = mistake.patternKey;
    pool = await db.exercise.findMany({ where: { patternKey: mistake.patternKey, isDiagnostic: false } });
    if (pool.length < 4 && mistake.skillId) {
      const extra = await db.exercise.findMany({
        where: { skillId: mistake.skillId, isDiagnostic: false, NOT: { patternKey: mistake.patternKey } },
      });
      pool = [...pool, ...extra];
    }
  }
  if (pool.length === 0) throw new ServiceError("INVALID", "No exercises available");

  const [attempts, activePatterns, state] = await Promise.all([
    db.exerciseAttempt.findMany({
      where: { studentId: student.id, exerciseId: { in: pool.map((e) => e.id) } },
      select: { exerciseId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    getActivePatterns(db, student.id),
    skillId ? db.studentSkill.findUnique({ where: { studentId_skillId: { studentId: student.id, skillId } } }) : null,
  ]);
  const lastAttemptAt = new Map(attempts.map((a) => [a.exerciseId, a.createdAt]));
  const count = planItem ? exercisesForMinutes(planItem.minutes) : 6;
  const chosen = selectExercises(pool, {
    count,
    proficiency: state?.proficiency ?? null,
    lastAttemptAt,
    activePatterns,
    now,
    seed: `${student.id}:${localDay(now, student.timezone)}:${input.target.kind === "skill" ? input.target.skillCode : input.target.patternKey}`,
  });

  const session = await db.studySession.create({
    data: {
      studentId: student.id,
      kind,
      skillId,
      patternKey,
      exerciseIds: chosen.map((e) => e.id),
      dailyPlanItemId: planItem?.id ?? null,
      startedAt: now,
    },
  });
  return session.id;
}

export async function getSessionView(db: Db, student: StudentCtx, sessionId: string): Promise<SessionViewDTO> {
  const session = await db.studySession.findFirst({
    where: { id: sessionId, studentId: student.id },
    include: { skill: true, attempts: true },
  });
  if (!session) throw new ServiceError("NOT_FOUND", "Session not found");
  const exercises = await db.exercise.findMany({
    where: { id: { in: session.exerciseIds } },
    include: { skill: { select: { id: true, name: true } } },
  });
  const byId = new Map(exercises.map((e) => [e.id, e]));
  // Assessments (diagnostic, checkpoint) reveal answers only after they are finished.
  const withhold = (session.kind === "DIAGNOSTIC" || session.kind === "CHECKPOINT") && !session.completedAt;
  const attemptByEx = new Map(session.attempts.map((a) => [a.exerciseId, a]));

  const items = session.exerciseIds
    .map((id) => byId.get(id))
    .filter((e): e is ExerciseWithSkill => Boolean(e))
    .map((ex) => {
      const attempt = attemptByEx.get(ex.id);
      return {
        exercise: toExerciseDTO(ex, student),
        answered: Boolean(attempt),
        feedback: attempt && !withhold ? toFeedbackDTO(ex, attempt.response as ExerciseResponse, attempt.isCorrect, student) : null,
      };
    });

  const title =
    session.kind === "DIAGNOSTIC"
      ? "Diagnostic assessment"
      : session.kind === "CHECKPOINT"
        ? "Checkpoint retest"
      : session.kind === "MISTAKE_REVIEW"
        ? "Mistake review"
        : (session.skill?.name ?? "Practice");
  return { id: session.id, kind: session.kind, title, completed: Boolean(session.completedAt), items };
}

export interface SubmitResult {
  /** Null for diagnostic sessions: answers are recorded without revealing correctness. */
  feedback: FeedbackDTO | null;
  answered: number;
  total: number;
  sessionCompleted: boolean;
}

/** Evaluate server-side, persist the attempt, update mastery and the Mistake Bank atomically. */
export async function submitAnswer(
  db: Db,
  student: StudentCtx,
  input: { sessionId: string; exerciseId: string; response: ExerciseResponse; timeSpentMs?: number },
  now = new Date(),
): Promise<SubmitResult> {
  try {
    return await db.$transaction((tx) => submitAnswerTx(tx, student, input, now));
  } catch (e) {
    // Concurrent double-submit: the unique (session, exercise) constraint fired; return the stored result.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return db.$transaction((tx) => submitAnswerTx(tx, student, input, now));
    }
    throw e;
  }
}

async function submitAnswerTx(
  tx: Tx,
  student: StudentCtx,
  input: { sessionId: string; exerciseId: string; response: ExerciseResponse; timeSpentMs?: number },
  now: Date,
): Promise<SubmitResult> {
  const session = await tx.studySession.findFirst({ where: { id: input.sessionId, studentId: student.id } });
  if (!session) throw new ServiceError("NOT_FOUND", "Session not found");
  if (!session.exerciseIds.includes(input.exerciseId)) throw new ServiceError("INVALID", "Exercise is not part of this session");

  const exercise = await tx.exercise.findUniqueOrThrow({ where: { id: input.exerciseId } });
  const total = session.exerciseIds.length;

  const existing = await tx.exerciseAttempt.findUnique({
    where: { studySessionId_exerciseId: { studySessionId: session.id, exerciseId: exercise.id } },
  });
  if (existing) {
    const answered = await tx.exerciseAttempt.count({ where: { studySessionId: session.id } });
    return {
      feedback: session.kind === "DIAGNOSTIC" || session.kind === "CHECKPOINT" ? null : toFeedbackDTO(exercise, existing.response as ExerciseResponse, existing.isCorrect, student),
      answered,
      total,
      sessionCompleted: Boolean(session.completedAt),
    };
  }
  if (session.completedAt) throw new ServiceError("CONFLICT", "Session already completed");

  const key = AnswerKeySchema.parse(exercise.answer);
  const options = (exercise.options as string[] | null) ?? null;
  if ("choiceIndex" in input.response && options && input.response.choiceIndex >= options.length) {
    throw new ServiceError("INVALID", "Choice out of range");
  }
  const result = evaluateResponse(exercise.type, key, options, input.response);

  const attempt = await tx.exerciseAttempt.create({
    data: {
      studentId: student.id,
      exerciseId: exercise.id,
      studySessionId: session.id,
      response: input.response,
      isCorrect: result.isCorrect,
      score: result.score,
      timeSpentMs: input.timeSpentMs,
      createdAt: now,
    },
  });

  await recordSkillObservation(
    tx,
    student.id,
    exercise.skillId,
    { score: result.score, difficulty: exercise.difficulty, day: localDay(now, student.timezone) },
    now,
  );

  if (result.isCorrect) {
    await recordPatternSuccess(tx, student.id, exercise.patternKey);
  } else {
    await recordMistake(
      tx,
      student.id,
      {
        patternKey: exercise.patternKey,
        category: exercise.mistakeCategory,
        subcategory: exercise.mistakeSubcategory,
        title: exercise.mistakeTitle,
        explanation: exercise.explanation,
        explanationUz: exercise.explanationUz,
        skillId: exercise.skillId,
      },
      {
        exerciseAttemptId: attempt.id,
        originalText: exercise.type === "MULTIPLE_CHOICE" ? fillGap(exercise.prompt, responseToText(input.response, options)) : responseToText(input.response, options),
        correctedText: exercise.type === "MULTIPLE_CHOICE" ? fillGap(exercise.prompt, result.correctAnswer) : result.correctAnswer,
      },
      now,
    );
  }

  const answered = await tx.exerciseAttempt.count({ where: { studySessionId: session.id } });
  let sessionCompleted = false;
  // Diagnostic sessions are completed explicitly (they also include the writing sample).
  if (answered >= total && session.kind !== "DIAGNOSTIC") {
    await completeSessionTx(tx, session.id, session.dailyPlanItemId, now);
    sessionCompleted = true;
  }
  const feedback =
    session.kind === "DIAGNOSTIC" || session.kind === "CHECKPOINT" ? null : toFeedbackDTO(exercise, input.response, result.isCorrect, student);
  return { feedback, answered, total, sessionCompleted };
}

/** Show a chosen option in its sentence context for the Mistake Bank, e.g. "The ___ rose" → "The figure rose". */
function fillGap(prompt: string, answer: string): string {
  if (!prompt.includes("___")) return answer;
  const filled = answer === "(no article)" ? prompt.replace(/___ ?/, "") : prompt.replace("___", answer);
  return filled.charAt(0).toUpperCase() + filled.slice(1);
}

export async function completeSessionTx(tx: Tx, sessionId: string, planItemId: string | null, now: Date) {
  await tx.studySession.update({ where: { id: sessionId }, data: { completedAt: now } });
  // A finished checkpoint retest completes its checkpoint's closed part.
  await tx.checkpoint.updateMany({ where: { studySessionId: sessionId, completedAt: null }, data: { completedAt: now } });
  if (planItemId) {
    await tx.dailyPlanItem.update({ where: { id: planItemId }, data: { status: "DONE", completedAt: now } });
  }
}
