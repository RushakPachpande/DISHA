-- CreateTable
CREATE TABLE "courses" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_program_settings" (
    "course_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "course_program_settings_pkey" PRIMARY KEY ("course_id","key")
);

-- AlterTable: add course_id columns (nullable for backfill)
ALTER TABLE "students" ADD COLUMN "course_id" TEXT;
ALTER TABLE "groups" ADD COLUMN "course_id" TEXT;
ALTER TABLE "specializations" ADD COLUMN "course_id" TEXT;
ALTER TABLE "quizzes" ADD COLUMN "course_id" TEXT;
ALTER TABLE "activities" ADD COLUMN "course_id" TEXT;
ALTER TABLE "reflections" ADD COLUMN "course_id" TEXT;
ALTER TABLE "assessments" ADD COLUMN "course_id" TEXT;
ALTER TABLE "attendance_sessions" ADD COLUMN "course_id" TEXT;

-- Drop old uniqueness constraints
DROP INDEX IF EXISTS "groups_code_key";
DROP INDEX IF EXISTS "groups_name_key";
DROP INDEX IF EXISTS "specializations_name_key";
DROP INDEX IF EXISTS "attendance_sessions_date_name_key";

-- CreateIndex
CREATE INDEX "courses_college_id_idx" ON "courses"("college_id");
CREATE UNIQUE INDEX "courses_college_id_code_key" ON "courses"("college_id", "code");
CREATE UNIQUE INDEX "courses_college_id_name_key" ON "courses"("college_id", "name");

CREATE UNIQUE INDEX "groups_course_id_code_key" ON "groups"("course_id", "code");
CREATE UNIQUE INDEX "groups_course_id_name_key" ON "groups"("course_id", "name");
CREATE INDEX "groups_course_id_idx" ON "groups"("course_id");
CREATE INDEX "groups_course_id_active_idx" ON "groups"("course_id", "active");

CREATE UNIQUE INDEX "specializations_course_id_name_key" ON "specializations"("course_id", "name");
CREATE INDEX "specializations_course_id_idx" ON "specializations"("course_id");

CREATE INDEX "students_course_id_idx" ON "students"("course_id");

CREATE INDEX "quizzes_course_id_idx" ON "quizzes"("course_id");
CREATE INDEX "quizzes_course_id_scheduled_date_status_idx" ON "quizzes"("course_id", "scheduled_date", "status");

CREATE INDEX "activities_course_id_idx" ON "activities"("course_id");
CREATE INDEX "activities_course_id_activity_date_idx" ON "activities"("course_id", "activity_date");

CREATE INDEX "reflections_course_id_idx" ON "reflections"("course_id");
CREATE INDEX "reflections_course_id_scheduled_date_status_idx" ON "reflections"("course_id", "scheduled_date", "status");

CREATE INDEX "assessments_course_id_idx" ON "assessments"("course_id");
CREATE INDEX "assessments_course_id_scheduled_date_status_idx" ON "assessments"("course_id", "scheduled_date", "status");

CREATE UNIQUE INDEX "attendance_sessions_course_id_date_name_key" ON "attendance_sessions"("course_id", "date", "name");
CREATE INDEX "attendance_sessions_course_id_idx" ON "attendance_sessions"("course_id");
CREATE INDEX "attendance_sessions_course_id_date_idx" ON "attendance_sessions"("course_id", "date");

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "course_program_settings" ADD CONSTRAINT "course_program_settings_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "students" ADD CONSTRAINT "students_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "groups" ADD CONSTRAINT "groups_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "specializations" ADD CONSTRAINT "specializations_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "activities" ADD CONSTRAINT "activities_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "reflections" ADD CONSTRAINT "reflections_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "assessments" ADD CONSTRAINT "assessments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
