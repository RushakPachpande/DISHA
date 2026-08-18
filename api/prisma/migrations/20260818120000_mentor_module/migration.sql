-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('admin', 'mentor');

-- CreateEnum
CREATE TYPE "EvaluationStatus" AS ENUM ('draft', 'submitted');

-- CreateEnum
CREATE TYPE "MentorDashboardFieldType" AS ENUM ('text', 'rating', 'number', 'dropdown');

-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'both';

-- AlterTable
ALTER TABLE "admin_users" ADD COLUMN "role" "AdminRole" NOT NULL DEFAULT 'admin';
ALTER TABLE "admin_users" ADD COLUMN "group_id" TEXT;

-- AlterTable
ALTER TABLE "activities" ADD COLUMN "max_individual_marks" INTEGER;
ALTER TABLE "activities" ADD COLUMN "max_group_marks" INTEGER;

-- Backfill split caps from existing max_marks
UPDATE "activities"
SET "max_individual_marks" = "max_marks"
WHERE "type" = 'individual';

UPDATE "activities"
SET "max_group_marks" = "max_marks"
WHERE "type" = 'group';

-- CreateTable
CREATE TABLE "activity_groups" (
    "activity_id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,

    CONSTRAINT "activity_groups_pkey" PRIMARY KEY ("activity_id","group_id")
);

-- CreateTable
CREATE TABLE "activity_evaluations" (
    "id" TEXT NOT NULL,
    "activity_id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "mentor_id" TEXT NOT NULL,
    "status" "EvaluationStatus" NOT NULL DEFAULT 'draft',
    "submitted_at" TIMESTAMP(3),
    "unlocked_at" TIMESTAMP(3),
    "unlocked_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "activity_evaluations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_evaluation_individuals" (
    "id" TEXT NOT NULL,
    "evaluation_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "marks" INTEGER NOT NULL,
    "remarks" TEXT,

    CONSTRAINT "activity_evaluation_individuals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_evaluation_groups" (
    "id" TEXT NOT NULL,
    "evaluation_id" TEXT NOT NULL,
    "marks" INTEGER NOT NULL,
    "remarks" TEXT,

    CONSTRAINT "activity_evaluation_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_dashboard_fields" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" "MentorDashboardFieldType" NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "options" JSONB,
    "order_index" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mentor_dashboard_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_dashboard_submissions" (
    "id" TEXT NOT NULL,
    "mentor_id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "submission_date" DATE NOT NULL,
    "status" "EvaluationStatus" NOT NULL DEFAULT 'draft',
    "submitted_at" TIMESTAMP(3),
    "reopened_at" TIMESTAMP(3),
    "reopened_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mentor_dashboard_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_dashboard_responses" (
    "id" TEXT NOT NULL,
    "submission_id" TEXT NOT NULL,
    "field_id" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "mentor_dashboard_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_role" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_group_id_key" ON "admin_users"("group_id");

-- CreateIndex
CREATE INDEX "activity_groups_group_id_idx" ON "activity_groups"("group_id");

-- CreateIndex
CREATE UNIQUE INDEX "activity_evaluations_activity_id_group_id_key" ON "activity_evaluations"("activity_id", "group_id");

-- CreateIndex
CREATE INDEX "activity_evaluations_mentor_id_idx" ON "activity_evaluations"("mentor_id");

-- CreateIndex
CREATE INDEX "activity_evaluations_group_id_status_idx" ON "activity_evaluations"("group_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "activity_evaluation_individuals_evaluation_id_student_id_key" ON "activity_evaluation_individuals"("evaluation_id", "student_id");

-- CreateIndex
CREATE INDEX "activity_evaluation_individuals_student_id_idx" ON "activity_evaluation_individuals"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "activity_evaluation_groups_evaluation_id_key" ON "activity_evaluation_groups"("evaluation_id");

-- CreateIndex
CREATE INDEX "mentor_dashboard_fields_active_order_index_idx" ON "mentor_dashboard_fields"("active", "order_index");

-- CreateIndex
CREATE UNIQUE INDEX "mentor_dashboard_submissions_group_id_submission_date_key" ON "mentor_dashboard_submissions"("group_id", "submission_date");

-- CreateIndex
CREATE INDEX "mentor_dashboard_submissions_mentor_id_submission_date_idx" ON "mentor_dashboard_submissions"("mentor_id", "submission_date");

-- CreateIndex
CREATE UNIQUE INDEX "mentor_dashboard_responses_submission_id_field_id_key" ON "mentor_dashboard_responses"("submission_id", "field_id");

-- CreateIndex
CREATE INDEX "mentor_dashboard_responses_field_id_idx" ON "mentor_dashboard_responses"("field_id");

-- CreateIndex
CREATE INDEX "audit_events_entity_type_entity_id_idx" ON "audit_events"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_events_actor_id_created_at_idx" ON "audit_events"("actor_id", "created_at");

-- AddForeignKey
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_groups" ADD CONSTRAINT "activity_groups_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_groups" ADD CONSTRAINT "activity_groups_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_evaluations" ADD CONSTRAINT "activity_evaluations_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_evaluations" ADD CONSTRAINT "activity_evaluations_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_evaluations" ADD CONSTRAINT "activity_evaluations_mentor_id_fkey" FOREIGN KEY ("mentor_id") REFERENCES "admin_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_evaluation_individuals" ADD CONSTRAINT "activity_evaluation_individuals_evaluation_id_fkey" FOREIGN KEY ("evaluation_id") REFERENCES "activity_evaluations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_evaluation_individuals" ADD CONSTRAINT "activity_evaluation_individuals_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_evaluation_groups" ADD CONSTRAINT "activity_evaluation_groups_evaluation_id_fkey" FOREIGN KEY ("evaluation_id") REFERENCES "activity_evaluations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_dashboard_submissions" ADD CONSTRAINT "mentor_dashboard_submissions_mentor_id_fkey" FOREIGN KEY ("mentor_id") REFERENCES "admin_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_dashboard_submissions" ADD CONSTRAINT "mentor_dashboard_submissions_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_dashboard_responses" ADD CONSTRAINT "mentor_dashboard_responses_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "mentor_dashboard_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_dashboard_responses" ADD CONSTRAINT "mentor_dashboard_responses_field_id_fkey" FOREIGN KEY ("field_id") REFERENCES "mentor_dashboard_fields"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed default Daily Mentor Dashboard field
INSERT INTO "mentor_dashboard_fields" ("id", "label", "type", "required", "options", "order_index", "active", "created_at", "updated_at")
VALUES (
  gen_random_uuid()::text,
  'Daily group observation',
  'text',
  true,
  NULL,
  0,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);
