-- CreateEnum
CREATE TYPE "Role" AS ENUM ('STUDENT', 'ADMIN');

-- CreateEnum
CREATE TYPE "LanguageMode" AS ENUM ('BILINGUAL', 'ENGLISH_DOMINANT', 'IMMERSION');

-- CreateEnum
CREATE TYPE "SkillCategory" AS ENUM ('GRAMMAR', 'VOCABULARY', 'COLLOCATION', 'SENTENCE', 'PARAGRAPH', 'IELTS_CRITERION');

-- CreateEnum
CREATE TYPE "MasteryState" AS ENUM ('NOT_ASSESSED', 'BEGINNER', 'DEVELOPING', 'COMPETENT', 'STRONG', 'MASTERED');

-- CreateEnum
CREATE TYPE "ExerciseType" AS ENUM ('MULTIPLE_CHOICE', 'GAP_FILL', 'ERROR_CORRECTION');

-- CreateEnum
CREATE TYPE "Cefr" AS ENUM ('A2', 'B1', 'B2', 'C1');

-- CreateEnum
CREATE TYPE "MistakeCategory" AS ENUM ('GRAMMAR', 'VOCABULARY', 'COLLOCATION', 'SENTENCE_STRUCTURE', 'PUNCTUATION', 'COHERENCE', 'TASK_RESPONSE', 'TASK_ACHIEVEMENT');

-- CreateEnum
CREATE TYPE "MistakeStatus" AS ENUM ('ACTIVE', 'IMPROVING', 'RESOLVED');

-- CreateEnum
CREATE TYPE "SessionKind" AS ENUM ('DIAGNOSTIC', 'PRACTICE', 'MISTAKE_REVIEW', 'VOCAB_REVIEW', 'WRITING');

-- CreateEnum
CREATE TYPE "AssessmentStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "PlanActivity" AS ENUM ('DIAGNOSTIC', 'VOCAB_SRS', 'COLLOCATIONS', 'GRAMMAR', 'SENTENCE', 'WRITING', 'MISTAKE_REVIEW');

-- CreateEnum
CREATE TYPE "PlanItemStatus" AS ENUM ('PENDING', 'DONE', 'SKIPPED');

-- CreateEnum
CREATE TYPE "VocabStatus" AS ENUM ('NEW', 'LEARNING', 'REVIEW', 'RELEARNING');

-- CreateEnum
CREATE TYPE "ReviewQuality" AS ENUM ('AGAIN', 'DIFFICULT', 'GOOD', 'EASY');

-- CreateEnum
CREATE TYPE "WritingTaskType" AS ENUM ('TASK1', 'TASK2');

-- CreateEnum
CREATE TYPE "WritingContext" AS ENUM ('DIAGNOSTIC', 'PRACTICE');

-- CreateEnum
CREATE TYPE "WritingStatus" AS ENUM ('AWAITING_EVALUATION', 'EVALUATED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'STUDENT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "targetBand" DECIMAL(2,1) NOT NULL DEFAULT 7.5,
    "dailyMinutes" INTEGER NOT NULL DEFAULT 90,
    "languageMode" "LanguageMode" NOT NULL DEFAULT 'BILINGUAL',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Tashkent',
    "onboardedAt" TIMESTAMP(3),
    "diagnosticCompletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Skill" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "category" "SkillCategory" NOT NULL,
    "name" TEXT NOT NULL,
    "nameUz" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "ieltsImportance" DOUBLE PRECISION NOT NULL,
    "prerequisiteWeight" DOUBLE PRECISION NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "practiceEnabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Skill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Exercise" (
    "id" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "subskill" TEXT NOT NULL,
    "type" "ExerciseType" NOT NULL,
    "cefr" "Cefr" NOT NULL,
    "difficulty" INTEGER NOT NULL,
    "ieltsRelevance" TEXT NOT NULL,
    "estimatedSeconds" INTEGER NOT NULL,
    "objective" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "instructionsUz" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "options" JSONB,
    "answer" JSONB NOT NULL,
    "explanation" TEXT NOT NULL,
    "explanationUz" TEXT NOT NULL,
    "distractorRationale" JSONB,
    "tags" TEXT[],
    "groupKey" TEXT NOT NULL,
    "mistakeCategory" "MistakeCategory" NOT NULL,
    "mistakeSubcategory" TEXT NOT NULL,
    "patternKey" TEXT NOT NULL,
    "mistakeTitle" TEXT NOT NULL,
    "isDiagnostic" BOOLEAN NOT NULL DEFAULT false,
    "collocationId" TEXT,
    "contentVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Exercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Collocation" (
    "id" TEXT NOT NULL,
    "phrase" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "meaning" TEXT NOT NULL,
    "uzbek" TEXT NOT NULL,
    "example" TEXT NOT NULL,
    "wrongAlternatives" TEXT[],
    "topicTags" TEXT[],

    CONSTRAINT "Collocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VocabularyItem" (
    "id" TEXT NOT NULL,
    "headword" TEXT NOT NULL,
    "partOfSpeech" TEXT NOT NULL,
    "cefr" "Cefr" NOT NULL,
    "uzbek" TEXT NOT NULL,
    "definition" TEXT NOT NULL,
    "ipa" TEXT,
    "example" TEXT NOT NULL,
    "gappedExample" TEXT NOT NULL,
    "acceptedForms" TEXT[],
    "wordFamily" TEXT[],
    "synonyms" JSONB NOT NULL,
    "antonyms" TEXT[],
    "collocations" TEXT[],
    "commonErrors" TEXT[],
    "topicTags" TEXT[],
    "sortOrder" INTEGER NOT NULL,

    CONSTRAINT "VocabularyItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WritingPrompt" (
    "id" TEXT NOT NULL,
    "taskType" "WritingTaskType" NOT NULL,
    "questionType" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "minWords" INTEGER NOT NULL,
    "timeMinutes" INTEGER NOT NULL,
    "isDiagnostic" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "WritingPrompt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentSkill" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "proficiency" DOUBLE PRECISION,
    "evidenceCount" INTEGER NOT NULL DEFAULT 0,
    "distinctDays" INTEGER NOT NULL DEFAULT 0,
    "lastPracticeDay" TEXT,
    "recentScores" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "masteryState" "MasteryState" NOT NULL DEFAULT 'NOT_ASSESSED',
    "lastPracticedAt" TIMESTAMP(3),
    "nextReviewAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentSkill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentSkillHistory" (
    "id" TEXT NOT NULL,
    "studentSkillId" TEXT NOT NULL,
    "proficiency" DOUBLE PRECISION NOT NULL,
    "masteryState" "MasteryState" NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentSkillHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiagnosticAssessment" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "status" "AssessmentStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "studySessionId" TEXT NOT NULL,
    "resultSummary" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "DiagnosticAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudySession" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "kind" "SessionKind" NOT NULL,
    "skillId" TEXT,
    "patternKey" TEXT,
    "exerciseIds" TEXT[],
    "dailyPlanItemId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "StudySession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExerciseAttempt" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "exerciseId" TEXT NOT NULL,
    "studySessionId" TEXT NOT NULL,
    "response" JSONB NOT NULL,
    "isCorrect" BOOLEAN NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "timeSpentMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExerciseAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentVocabulary" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "vocabularyItemId" TEXT NOT NULL,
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

    CONSTRAINT "StudentVocabulary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VocabularyReview" (
    "id" TEXT NOT NULL,
    "studentVocabularyId" TEXT NOT NULL,
    "response" TEXT NOT NULL,
    "wasCorrect" BOOLEAN NOT NULL,
    "quality" "ReviewQuality" NOT NULL,
    "intervalBefore" DOUBLE PRECISION NOT NULL,
    "intervalAfter" DOUBLE PRECISION NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VocabularyReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Mistake" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "skillId" TEXT,
    "patternKey" TEXT NOT NULL,
    "category" "MistakeCategory" NOT NULL,
    "subcategory" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "explanationUz" TEXT NOT NULL,
    "severity" INTEGER NOT NULL DEFAULT 2,
    "occurrenceCount" INTEGER NOT NULL DEFAULT 0,
    "correctStreak" INTEGER NOT NULL DEFAULT 0,
    "status" "MistakeStatus" NOT NULL DEFAULT 'ACTIVE',
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Mistake_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MistakeOccurrence" (
    "id" TEXT NOT NULL,
    "mistakeId" TEXT NOT NULL,
    "exerciseAttemptId" TEXT,
    "writingSubmissionId" TEXT,
    "originalText" TEXT NOT NULL,
    "correctedText" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MistakeOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyPlan" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "planDate" TEXT NOT NULL,
    "budgetMinutes" INTEGER NOT NULL,
    "totalMinutes" INTEGER NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyPlanItem" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "activity" "PlanActivity" NOT NULL,
    "skillId" TEXT,
    "patternKey" TEXT,
    "minutes" INTEGER NOT NULL,
    "priorityScore" DOUBLE PRECISION,
    "reason" TEXT NOT NULL,
    "reasonUz" TEXT NOT NULL,
    "status" "PlanItemStatus" NOT NULL DEFAULT 'PENDING',
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "DailyPlanItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WritingSubmission" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "promptId" TEXT NOT NULL,
    "promptSnapshot" TEXT NOT NULL,
    "taskType" "WritingTaskType" NOT NULL,
    "context" "WritingContext" NOT NULL,
    "response" TEXT NOT NULL,
    "wordCount" INTEGER NOT NULL,
    "timeSpentSec" INTEGER,
    "status" "WritingStatus" NOT NULL DEFAULT 'AWAITING_EVALUATION',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WritingSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "LoginAttempt_email_createdAt_idx" ON "LoginAttempt"("email", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StudentProfile_userId_key" ON "StudentProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Skill_code_key" ON "Skill"("code");

-- CreateIndex
CREATE INDEX "Exercise_skillId_isDiagnostic_idx" ON "Exercise"("skillId", "isDiagnostic");

-- CreateIndex
CREATE INDEX "Exercise_patternKey_idx" ON "Exercise"("patternKey");

-- CreateIndex
CREATE UNIQUE INDEX "Collocation_phrase_key" ON "Collocation"("phrase");

-- CreateIndex
CREATE UNIQUE INDEX "VocabularyItem_headword_key" ON "VocabularyItem"("headword");

-- CreateIndex
CREATE INDEX "StudentSkill_studentId_idx" ON "StudentSkill"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentSkill_studentId_skillId_key" ON "StudentSkill"("studentId", "skillId");

-- CreateIndex
CREATE INDEX "StudentSkillHistory_studentSkillId_recordedAt_idx" ON "StudentSkillHistory"("studentSkillId", "recordedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DiagnosticAssessment_studySessionId_key" ON "DiagnosticAssessment"("studySessionId");

-- CreateIndex
CREATE INDEX "DiagnosticAssessment_studentId_idx" ON "DiagnosticAssessment"("studentId");

-- CreateIndex
CREATE INDEX "StudySession_studentId_startedAt_idx" ON "StudySession"("studentId", "startedAt");

-- CreateIndex
CREATE INDEX "ExerciseAttempt_studentId_createdAt_idx" ON "ExerciseAttempt"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "ExerciseAttempt_studentId_exerciseId_idx" ON "ExerciseAttempt"("studentId", "exerciseId");

-- CreateIndex
CREATE UNIQUE INDEX "ExerciseAttempt_studySessionId_exerciseId_key" ON "ExerciseAttempt"("studySessionId", "exerciseId");

-- CreateIndex
CREATE INDEX "StudentVocabulary_studentId_dueAt_idx" ON "StudentVocabulary"("studentId", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "StudentVocabulary_studentId_vocabularyItemId_key" ON "StudentVocabulary"("studentId", "vocabularyItemId");

-- CreateIndex
CREATE INDEX "VocabularyReview_studentVocabularyId_reviewedAt_idx" ON "VocabularyReview"("studentVocabularyId", "reviewedAt");

-- CreateIndex
CREATE INDEX "Mistake_studentId_status_idx" ON "Mistake"("studentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Mistake_studentId_patternKey_key" ON "Mistake"("studentId", "patternKey");

-- CreateIndex
CREATE INDEX "MistakeOccurrence_mistakeId_occurredAt_idx" ON "MistakeOccurrence"("mistakeId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "DailyPlan_studentId_planDate_key" ON "DailyPlan"("studentId", "planDate");

-- CreateIndex
CREATE INDEX "DailyPlanItem_planId_idx" ON "DailyPlanItem"("planId");

-- CreateIndex
CREATE INDEX "WritingSubmission_studentId_createdAt_idx" ON "WritingSubmission"("studentId", "createdAt");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentProfile" ADD CONSTRAINT "StudentProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_collocationId_fkey" FOREIGN KEY ("collocationId") REFERENCES "Collocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentSkill" ADD CONSTRAINT "StudentSkill_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentSkill" ADD CONSTRAINT "StudentSkill_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentSkillHistory" ADD CONSTRAINT "StudentSkillHistory_studentSkillId_fkey" FOREIGN KEY ("studentSkillId") REFERENCES "StudentSkill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiagnosticAssessment" ADD CONSTRAINT "DiagnosticAssessment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiagnosticAssessment" ADD CONSTRAINT "DiagnosticAssessment_studySessionId_fkey" FOREIGN KEY ("studySessionId") REFERENCES "StudySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudySession" ADD CONSTRAINT "StudySession_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudySession" ADD CONSTRAINT "StudySession_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudySession" ADD CONSTRAINT "StudySession_dailyPlanItemId_fkey" FOREIGN KEY ("dailyPlanItemId") REFERENCES "DailyPlanItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExerciseAttempt" ADD CONSTRAINT "ExerciseAttempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExerciseAttempt" ADD CONSTRAINT "ExerciseAttempt_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExerciseAttempt" ADD CONSTRAINT "ExerciseAttempt_studySessionId_fkey" FOREIGN KEY ("studySessionId") REFERENCES "StudySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentVocabulary" ADD CONSTRAINT "StudentVocabulary_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentVocabulary" ADD CONSTRAINT "StudentVocabulary_vocabularyItemId_fkey" FOREIGN KEY ("vocabularyItemId") REFERENCES "VocabularyItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VocabularyReview" ADD CONSTRAINT "VocabularyReview_studentVocabularyId_fkey" FOREIGN KEY ("studentVocabularyId") REFERENCES "StudentVocabulary"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mistake" ADD CONSTRAINT "Mistake_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mistake" ADD CONSTRAINT "Mistake_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MistakeOccurrence" ADD CONSTRAINT "MistakeOccurrence_mistakeId_fkey" FOREIGN KEY ("mistakeId") REFERENCES "Mistake"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MistakeOccurrence" ADD CONSTRAINT "MistakeOccurrence_exerciseAttemptId_fkey" FOREIGN KEY ("exerciseAttemptId") REFERENCES "ExerciseAttempt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MistakeOccurrence" ADD CONSTRAINT "MistakeOccurrence_writingSubmissionId_fkey" FOREIGN KEY ("writingSubmissionId") REFERENCES "WritingSubmission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyPlan" ADD CONSTRAINT "DailyPlan_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyPlanItem" ADD CONSTRAINT "DailyPlanItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DailyPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyPlanItem" ADD CONSTRAINT "DailyPlanItem_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WritingSubmission" ADD CONSTRAINT "WritingSubmission_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WritingSubmission" ADD CONSTRAINT "WritingSubmission_promptId_fkey" FOREIGN KEY ("promptId") REFERENCES "WritingPrompt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
