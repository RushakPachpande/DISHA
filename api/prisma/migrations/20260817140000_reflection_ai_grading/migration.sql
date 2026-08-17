-- CreateEnum
CREATE TYPE "ReflectionReviewStatus" AS ENUM ('auto_passed', 'pending_review', 'approved', 'rejected');

-- AlterTable
ALTER TABLE "reflection_questions" ADD COLUMN "expected_answer" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "reflection_submissions" ADD COLUMN "completed_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "reflection_answers"
  ADD COLUMN "match_score" DOUBLE PRECISION,
  ADD COLUMN "review_status" "ReflectionReviewStatus" NOT NULL DEFAULT 'pending_review',
  ADD COLUMN "review_notes" TEXT,
  ADD COLUMN "graded_at" TIMESTAMP(3),
  ADD COLUMN "reviewed_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "reflection_answers_review_status_idx" ON "reflection_answers"("review_status");
