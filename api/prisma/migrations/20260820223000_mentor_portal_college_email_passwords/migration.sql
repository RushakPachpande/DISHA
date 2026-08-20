-- Drop leftover mentor evaluation + daily dashboard tables
DROP TABLE IF EXISTS "activity_evaluation_individuals";
DROP TABLE IF EXISTS "activity_evaluation_groups";
DROP TABLE IF EXISTS "activity_evaluations";
DROP TABLE IF EXISTS "mentor_dashboard_responses";
DROP TABLE IF EXISTS "mentor_dashboard_submissions";
DROP TABLE IF EXISTS "mentor_dashboard_fields";

DROP TYPE IF EXISTS "EvaluationStatus";
DROP TYPE IF EXISTS "MentorDashboardFieldType";

-- AlterTable
ALTER TABLE "admin_users" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "students" ADD COLUMN "college_email" TEXT;
ALTER TABLE "students" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "students_college_email_key" ON "students"("college_email");

-- AlterTable
ALTER TABLE "reflections" ADD COLUMN "evaluation_enabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "reflection_questions" ALTER COLUMN "expected_answer" SET DEFAULT '';
