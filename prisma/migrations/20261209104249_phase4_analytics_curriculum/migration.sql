-- CreateEnum
CREATE TYPE "MockExamStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PlanActivity" ADD VALUE 'CHECKPOINT';
ALTER TYPE "PlanActivity" ADD VALUE 'MOCK_EXAM';

-- AlterEnum
ALTER TYPE "SessionKind" ADD VALUE 'CHECKPOINT';

-- AlterEnum
ALTER TYPE "WritingContext" ADD VALUE 'MOCK';

-- AlterTable
ALTER TABLE "StudentProfile" ADD COLUMN     "languageModeChangedAt" TIMESTAMP(3),
ADD COLUMN     "languageSuggestionDismissedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Checkpoint" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "studySessionId" TEXT NOT NULL,
    "mockExamId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "Checkpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MockExam" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "status" "MockExamStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "task1PromptId" TEXT NOT NULL,
    "task2PromptId" TEXT NOT NULL,
    "task1SubmissionId" TEXT,
    "task2SubmissionId" TEXT,
    "dailyPlanItemId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadlineAt" TIMESTAMP(3) NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "overtimeSec" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MockExam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeeklyReport" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "weekNumber" INTEGER NOT NULL,
    "startDay" TEXT NOT NULL,
    "endDay" TEXT NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeeklyReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Checkpoint_studySessionId_key" ON "Checkpoint"("studySessionId");

-- CreateIndex
CREATE UNIQUE INDEX "Checkpoint_mockExamId_key" ON "Checkpoint"("mockExamId");

-- CreateIndex
CREATE UNIQUE INDEX "Checkpoint_studentId_number_key" ON "Checkpoint"("studentId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "MockExam_task1SubmissionId_key" ON "MockExam"("task1SubmissionId");

-- CreateIndex
CREATE UNIQUE INDEX "MockExam_task2SubmissionId_key" ON "MockExam"("task2SubmissionId");

-- CreateIndex
CREATE INDEX "MockExam_studentId_startedAt_idx" ON "MockExam"("studentId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyReport_studentId_weekNumber_key" ON "WeeklyReport"("studentId", "weekNumber");

-- AddForeignKey
ALTER TABLE "Checkpoint" ADD CONSTRAINT "Checkpoint_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checkpoint" ADD CONSTRAINT "Checkpoint_studySessionId_fkey" FOREIGN KEY ("studySessionId") REFERENCES "StudySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checkpoint" ADD CONSTRAINT "Checkpoint_mockExamId_fkey" FOREIGN KEY ("mockExamId") REFERENCES "MockExam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MockExam" ADD CONSTRAINT "MockExam_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MockExam" ADD CONSTRAINT "MockExam_task1SubmissionId_fkey" FOREIGN KEY ("task1SubmissionId") REFERENCES "WritingSubmission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MockExam" ADD CONSTRAINT "MockExam_task2SubmissionId_fkey" FOREIGN KEY ("task2SubmissionId") REFERENCES "WritingSubmission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MockExam" ADD CONSTRAINT "MockExam_dailyPlanItemId_fkey" FOREIGN KEY ("dailyPlanItemId") REFERENCES "DailyPlanItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyReport" ADD CONSTRAINT "WeeklyReport_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
