-- CreateEnum
CREATE TYPE "AIFeature" AS ENUM ('WRITING_EVALUATION', 'REVISION_CHECK');

-- CreateEnum
CREATE TYPE "AIUsageStatus" AS ENUM ('SUCCESS', 'INVALID_OUTPUT', 'REFUSED', 'ERROR');

-- CreateEnum
CREATE TYPE "FeedbackCategory" AS ENUM ('GRAMMAR', 'SPELLING_PUNCTUATION', 'WORD_CHOICE', 'COLLOCATION', 'AWKWARD_EXPRESSION', 'COHERENCE_LOGIC', 'TASK_RELEVANCE', 'STYLISTIC_IMPROVEMENT');

-- CreateEnum
CREATE TYPE "RevisionVerdict" AS ENUM ('FIXED', 'PARTIALLY_FIXED', 'NOT_FIXED');

-- AlterEnum
ALTER TYPE "WritingStatus" ADD VALUE 'EVALUATING';

-- AlterTable
ALTER TABLE "WritingSubmission" ADD COLUMN     "evaluationStartedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PromptVersion" (
    "id" TEXT NOT NULL,
    "feature" "AIFeature" NOT NULL,
    "version" INTEGER NOT NULL,
    "outputSchema" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "systemPrompt" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PromptVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AIUsageLog" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "feature" "AIFeature" NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersionId" TEXT,
    "writingSubmissionId" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "status" "AIUsageStatus" NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheReadTokens" INTEGER NOT NULL DEFAULT 0,
    "latencyMs" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "localDay" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AIUsageLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WritingEvaluation" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "promptVersionId" TEXT NOT NULL,
    "outputSchema" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "overallBand" DECIMAL(2,1) NOT NULL,
    "modelOverallBand" DECIMAL(2,1),
    "taskBand" DECIMAL(2,1) NOT NULL,
    "coherenceBand" DECIMAL(2,1) NOT NULL,
    "lexicalBand" DECIMAL(2,1) NOT NULL,
    "grammarBand" DECIMAL(2,1) NOT NULL,
    "result" JSONB NOT NULL,
    "droppedItems" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WritingEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WritingFeedback" (
    "id" TEXT NOT NULL,
    "evaluationId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "original" TEXT NOT NULL,
    "category" "FeedbackCategory" NOT NULL,
    "isError" BOOLEAN NOT NULL,
    "explanation" TEXT NOT NULL,
    "explanationUz" TEXT NOT NULL,
    "corrected" TEXT,
    "alternative" TEXT,
    "practicePrompt" TEXT NOT NULL,
    "patternKey" TEXT,
    "mistakeId" TEXT,

    CONSTRAINT "WritingFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WritingRevision" (
    "id" TEXT NOT NULL,
    "feedbackId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "revisedText" TEXT NOT NULL,
    "verdict" "RevisionVerdict" NOT NULL,
    "comment" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WritingRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AIUsageLog_studentId_feature_localDay_idx" ON "AIUsageLog"("studentId", "feature", "localDay");

-- CreateIndex
CREATE UNIQUE INDEX "WritingEvaluation_submissionId_key" ON "WritingEvaluation"("submissionId");

-- CreateIndex
CREATE INDEX "WritingEvaluation_studentId_createdAt_idx" ON "WritingEvaluation"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "WritingFeedback_evaluationId_position_idx" ON "WritingFeedback"("evaluationId", "position");

-- CreateIndex
CREATE INDEX "WritingRevision_feedbackId_createdAt_idx" ON "WritingRevision"("feedbackId", "createdAt");

-- AddForeignKey
ALTER TABLE "AIUsageLog" ADD CONSTRAINT "AIUsageLog_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AIUsageLog" ADD CONSTRAINT "AIUsageLog_promptVersionId_fkey" FOREIGN KEY ("promptVersionId") REFERENCES "PromptVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AIUsageLog" ADD CONSTRAINT "AIUsageLog_writingSubmissionId_fkey" FOREIGN KEY ("writingSubmissionId") REFERENCES "WritingSubmission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WritingEvaluation" ADD CONSTRAINT "WritingEvaluation_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "WritingSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WritingEvaluation" ADD CONSTRAINT "WritingEvaluation_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WritingEvaluation" ADD CONSTRAINT "WritingEvaluation_promptVersionId_fkey" FOREIGN KEY ("promptVersionId") REFERENCES "PromptVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WritingFeedback" ADD CONSTRAINT "WritingFeedback_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "WritingEvaluation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WritingFeedback" ADD CONSTRAINT "WritingFeedback_mistakeId_fkey" FOREIGN KEY ("mistakeId") REFERENCES "Mistake"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WritingRevision" ADD CONSTRAINT "WritingRevision_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "WritingFeedback"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WritingRevision" ADD CONSTRAINT "WritingRevision_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
