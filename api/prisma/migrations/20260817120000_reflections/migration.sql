-- CreateEnum
CREATE TYPE "ReflectionStatus" AS ENUM ('draft', 'published', 'closed');

-- CreateTable
CREATE TABLE "reflections" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "scheduled_date" DATE NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "status" "ReflectionStatus" NOT NULL DEFAULT 'draft',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reflections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reflection_questions" (
    "id" TEXT NOT NULL,
    "reflection_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "order_index" INTEGER NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reflection_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reflection_submissions" (
    "id" TEXT NOT NULL,
    "reflection_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reflection_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reflection_answers" (
    "id" TEXT NOT NULL,
    "submission_id" TEXT NOT NULL,
    "question_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,

    CONSTRAINT "reflection_answers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reflections_scheduled_date_status_idx" ON "reflections"("scheduled_date", "status");

-- CreateIndex
CREATE INDEX "reflection_questions_reflection_id_idx" ON "reflection_questions"("reflection_id");

-- CreateIndex
CREATE INDEX "reflection_submissions_student_id_idx" ON "reflection_submissions"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "reflection_submissions_reflection_id_student_id_key" ON "reflection_submissions"("reflection_id", "student_id");

-- CreateIndex
CREATE INDEX "reflection_answers_question_id_idx" ON "reflection_answers"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "reflection_answers_submission_id_question_id_key" ON "reflection_answers"("submission_id", "question_id");

-- AddForeignKey
ALTER TABLE "reflection_questions" ADD CONSTRAINT "reflection_questions_reflection_id_fkey" FOREIGN KEY ("reflection_id") REFERENCES "reflections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reflection_submissions" ADD CONSTRAINT "reflection_submissions_reflection_id_fkey" FOREIGN KEY ("reflection_id") REFERENCES "reflections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reflection_submissions" ADD CONSTRAINT "reflection_submissions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reflection_answers" ADD CONSTRAINT "reflection_answers_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "reflection_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reflection_answers" ADD CONSTRAINT "reflection_answers_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "reflection_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
