-- AlterEnum
ALTER TYPE "AttendanceMarkSource" ADD VALUE 'check_in';

-- CreateEnum
CREATE TYPE "AttendanceMarkMode" AS ENUM ('qr', 'check_in');

-- AlterTable
ALTER TABLE "attendance_sessions" ADD COLUMN "mark_mode" "AttendanceMarkMode" NOT NULL DEFAULT 'qr';

-- CreateTable
CREATE TABLE "campus_location_presets" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "campus_location_presets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "campus_location_presets_name_key" ON "campus_location_presets"("name");

-- CreateIndex
CREATE INDEX "campus_location_presets_sort_order_idx" ON "campus_location_presets"("sort_order");
