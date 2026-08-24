CREATE TYPE "DailyScoreStatus" AS ENUM ('good', 'caution', 'lagging', 'pending');

CREATE TYPE "DailyScoreScenario" AS ENUM (
  'quiz_att_ref',
  'quiz_att_act_ref',
  'att_act_ref',
  'att_ref',
  'incomplete'
);

CREATE TABLE "group_daily_performances" (
  "id" TEXT NOT NULL,
  "group_id" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "quiz_score" DOUBLE PRECISION,
  "attendance_score" DOUBLE PRECISION,
  "activity_score" DOUBLE PRECISION,
  "reflection_score" DOUBLE PRECISION,
  "quiz_weight" INTEGER NOT NULL,
  "attendance_weight" INTEGER NOT NULL,
  "activity_weight" INTEGER NOT NULL,
  "reflection_weight" INTEGER NOT NULL,
  "daily_score" DOUBLE PRECISION,
  "status" "DailyScoreStatus" NOT NULL,
  "quiz_applicable" BOOLEAN NOT NULL,
  "activity_applicable" BOOLEAN NOT NULL,
  "reflection_applicable" BOOLEAN NOT NULL,
  "attendance_applicable" BOOLEAN NOT NULL,
  "activity_pending" BOOLEAN NOT NULL,
  "calculation_scenario" "DailyScoreScenario" NOT NULL,
  "rank" INTEGER,
  "member_count" INTEGER NOT NULL,
  "finalized_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "group_daily_performances_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "group_daily_performances_group_id_date_key" ON "group_daily_performances"("group_id", "date");
CREATE INDEX "group_daily_performances_date_idx" ON "group_daily_performances"("date");

ALTER TABLE "group_daily_performances"
  ADD CONSTRAINT "group_daily_performances_group_id_fkey"
  FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "student_daily_performances" (
  "id" TEXT NOT NULL,
  "student_id" TEXT NOT NULL,
  "group_id" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "student_name" TEXT NOT NULL,
  "quiz_score" DOUBLE PRECISION,
  "quiz_marks" DOUBLE PRECISION,
  "quiz_max" DOUBLE PRECISION,
  "attendance_score" DOUBLE PRECISION,
  "activity_score" DOUBLE PRECISION,
  "activity_marks" DOUBLE PRECISION,
  "activity_max" DOUBLE PRECISION,
  "reflection_score" DOUBLE PRECISION,
  "quiz_weight" INTEGER NOT NULL,
  "attendance_weight" INTEGER NOT NULL,
  "activity_weight" INTEGER NOT NULL,
  "reflection_weight" INTEGER NOT NULL,
  "daily_score" DOUBLE PRECISION,
  "status" "DailyScoreStatus" NOT NULL,
  "quiz_applicable" BOOLEAN NOT NULL,
  "activity_applicable" BOOLEAN NOT NULL,
  "reflection_applicable" BOOLEAN NOT NULL,
  "attendance_applicable" BOOLEAN NOT NULL,
  "activity_pending" BOOLEAN NOT NULL,
  "calculation_scenario" "DailyScoreScenario" NOT NULL,
  "rank" INTEGER,
  "finalized_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "student_daily_performances_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "student_daily_performances_student_id_date_key" ON "student_daily_performances"("student_id", "date");
CREATE INDEX "student_daily_performances_group_id_date_idx" ON "student_daily_performances"("group_id", "date");
CREATE INDEX "student_daily_performances_date_idx" ON "student_daily_performances"("date");

ALTER TABLE "student_daily_performances"
  ADD CONSTRAINT "student_daily_performances_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;
