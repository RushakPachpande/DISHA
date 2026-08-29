-- AlterTable
ALTER TABLE "reflections" ADD COLUMN "max_points" INTEGER NOT NULL DEFAULT 100;

-- AlterTable
ALTER TABLE "reflection_submissions" ADD COLUMN "points" INTEGER;

-- AlterTable
ALTER TABLE "group_daily_performances" ADD COLUMN "reflection_pending" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "student_daily_performances" ADD COLUMN "reflection_pending" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "student_daily_performances" ADD COLUMN "reflection_marks" DOUBLE PRECISION;
ALTER TABLE "student_daily_performances" ADD COLUMN "reflection_max" DOUBLE PRECISION;
