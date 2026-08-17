-- CreateEnum
CREATE TYPE "ActivityType" AS ENUM ('individual', 'group');

-- CreateEnum
CREATE TYPE "ActivityStatus" AS ENUM ('draft', 'active', 'completed');

-- CreateTable
CREATE TABLE "activities" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" "ActivityType" NOT NULL,
    "max_marks" INTEGER NOT NULL,
    "activity_date" DATE NOT NULL,
    "status" "ActivityStatus" NOT NULL DEFAULT 'draft',
    "counts_for_leaderboard" BOOLEAN NOT NULL DEFAULT true,
    "visible_to_students" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "individual_activity_scores" (
    "id" TEXT NOT NULL,
    "activity_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "marks" INTEGER NOT NULL,
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "individual_activity_scores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_activity_scores" (
    "id" TEXT NOT NULL,
    "activity_id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "marks" INTEGER NOT NULL,
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_activity_scores_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "activities_type_status_idx" ON "activities"("type", "status");

-- CreateIndex
CREATE INDEX "activities_activity_date_idx" ON "activities"("activity_date");

-- CreateIndex
CREATE INDEX "individual_activity_scores_student_id_idx" ON "individual_activity_scores"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "individual_activity_scores_activity_id_student_id_key" ON "individual_activity_scores"("activity_id", "student_id");

-- CreateIndex
CREATE INDEX "group_activity_scores_group_id_idx" ON "group_activity_scores"("group_id");

-- CreateIndex
CREATE UNIQUE INDEX "group_activity_scores_activity_id_group_id_key" ON "group_activity_scores"("activity_id", "group_id");

-- AddForeignKey
ALTER TABLE "individual_activity_scores" ADD CONSTRAINT "individual_activity_scores_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "individual_activity_scores" ADD CONSTRAINT "individual_activity_scores_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_activity_scores" ADD CONSTRAINT "group_activity_scores_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_activity_scores" ADD CONSTRAINT "group_activity_scores_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
