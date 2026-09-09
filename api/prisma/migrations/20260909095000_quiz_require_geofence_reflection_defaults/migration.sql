-- AlterTable
ALTER TABLE "quizzes" ADD COLUMN "require_geofence" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "reflections" ALTER COLUMN "evaluation_enabled" SET DEFAULT false;
ALTER TABLE "reflections" ALTER COLUMN "max_points" SET DEFAULT 5;
