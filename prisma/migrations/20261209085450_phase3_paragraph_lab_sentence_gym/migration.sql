-- CreateEnum
CREATE TYPE "OpenTaskKind" AS ENUM ('WORD_SENTENCE', 'COLLOCATION_SENTENCE', 'PHRASE_SENTENCE', 'SENTENCE_COMBINING', 'PARAGRAPH');

-- CreateEnum
CREATE TYPE "OpenVerdict" AS ENUM ('MEETS', 'PARTLY', 'NOT_YET');

-- AlterEnum
ALTER TYPE "AIFeature" ADD VALUE 'OPEN_PRODUCTION';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PlanActivity" ADD VALUE 'COLLOCATION_SRS';
ALTER TYPE "PlanActivity" ADD VALUE 'SENTENCE_GYM';
ALTER TYPE "PlanActivity" ADD VALUE 'PARAGRAPH';

-- AlterTable
ALTER TABLE "Collocation" ADD COLUMN     "acceptedAnswers" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "gappedExample" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "MistakeOccurrence" ADD COLUMN     "openTaskAttemptId" TEXT;

-- AlterTable
ALTER TABLE "WritingPrompt" ADD COLUMN     "visual" JSONB;

-- AlterTable
ALTER TABLE "WritingSubmission" ADD COLUMN     "visualSnapshot" JSONB;

-- CreateTable
CREATE TABLE "Phrase" (
    "id" TEXT NOT NULL,
    "function" TEXT NOT NULL,
    "taskType" TEXT NOT NULL,
    "phrase" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "example" TEXT NOT NULL,
    "uzbek" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "commonErrors" TEXT[],
    "sortOrder" INTEGER NOT NULL,

    CONSTRAINT "Phrase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpenTask" (
    "id" TEXT NOT NULL,
    "kind" "OpenTaskKind" NOT NULL,
    "skillId" TEXT NOT NULL,
    "cefr" "Cefr" NOT NULL,
    "difficulty" INTEGER NOT NULL,
    "estimatedSeconds" INTEGER NOT NULL,
    "objective" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "instructionsUz" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "inputs" TEXT[],
    "requiredAny" JSONB NOT NULL,
    "minWords" INTEGER NOT NULL,
    "maxWords" INTEGER NOT NULL,
    "maxSentences" INTEGER,
    "rubric" JSONB NOT NULL,
    "modelAnswers" TEXT[],
    "acceptableVariations" TEXT[],
    "commonWeaknesses" TEXT[],
    "tags" TEXT[],
    "collocationId" TEXT,
    "vocabularyItemId" TEXT,
    "phraseFunction" TEXT,
    "contentVersion" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "OpenTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentCollocation" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "collocationId" TEXT NOT NULL,
    "status" "VocabStatus" NOT NULL DEFAULT 'NEW',
    "intervalDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ease" DOUBLE PRECISION NOT NULL DEFAULT 2.5,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "consecutiveCorrect" INTEGER NOT NULL DEFAULT 0,
    "lapses" INTEGER NOT NULL DEFAULT 0,
    "reviewCount" INTEGER NOT NULL DEFAULT 0,
    "lastQuality" "ReviewQuality",
    "lastReviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentCollocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollocationReview" (
    "id" TEXT NOT NULL,
    "studentCollocationId" TEXT NOT NULL,
    "response" TEXT NOT NULL,
    "wasCorrect" BOOLEAN NOT NULL,
    "quality" "ReviewQuality" NOT NULL,
    "intervalBefore" DOUBLE PRECISION NOT NULL,
    "intervalAfter" DOUBLE PRECISION NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CollocationReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpenTaskAttempt" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "response" TEXT NOT NULL,
    "wordCount" INTEGER NOT NULL,
    "verdict" "OpenVerdict" NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "result" JSONB NOT NULL,
    "droppedItems" INTEGER NOT NULL DEFAULT 0,
    "promptVersionId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "dailyPlanItemId" TEXT,
    "localDay" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpenTaskAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OpenTask_kind_idx" ON "OpenTask"("kind");

-- CreateIndex
CREATE INDEX "StudentCollocation_studentId_dueAt_idx" ON "StudentCollocation"("studentId", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "StudentCollocation_studentId_collocationId_key" ON "StudentCollocation"("studentId", "collocationId");

-- CreateIndex
CREATE INDEX "CollocationReview_studentCollocationId_reviewedAt_idx" ON "CollocationReview"("studentCollocationId", "reviewedAt");

-- CreateIndex
CREATE INDEX "OpenTaskAttempt_studentId_createdAt_idx" ON "OpenTaskAttempt"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "OpenTaskAttempt_studentId_taskId_idx" ON "OpenTaskAttempt"("studentId", "taskId");

-- AddForeignKey
ALTER TABLE "OpenTask" ADD CONSTRAINT "OpenTask_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenTask" ADD CONSTRAINT "OpenTask_collocationId_fkey" FOREIGN KEY ("collocationId") REFERENCES "Collocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenTask" ADD CONSTRAINT "OpenTask_vocabularyItemId_fkey" FOREIGN KEY ("vocabularyItemId") REFERENCES "VocabularyItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentCollocation" ADD CONSTRAINT "StudentCollocation_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentCollocation" ADD CONSTRAINT "StudentCollocation_collocationId_fkey" FOREIGN KEY ("collocationId") REFERENCES "Collocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollocationReview" ADD CONSTRAINT "CollocationReview_studentCollocationId_fkey" FOREIGN KEY ("studentCollocationId") REFERENCES "StudentCollocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MistakeOccurrence" ADD CONSTRAINT "MistakeOccurrence_openTaskAttemptId_fkey" FOREIGN KEY ("openTaskAttemptId") REFERENCES "OpenTaskAttempt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenTaskAttempt" ADD CONSTRAINT "OpenTaskAttempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenTaskAttempt" ADD CONSTRAINT "OpenTaskAttempt_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "OpenTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenTaskAttempt" ADD CONSTRAINT "OpenTaskAttempt_promptVersionId_fkey" FOREIGN KEY ("promptVersionId") REFERENCES "PromptVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenTaskAttempt" ADD CONSTRAINT "OpenTaskAttempt_dailyPlanItemId_fkey" FOREIGN KEY ("dailyPlanItemId") REFERENCES "DailyPlanItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
