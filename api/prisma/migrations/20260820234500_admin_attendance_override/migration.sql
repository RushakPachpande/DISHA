-- AlterEnum
ALTER TYPE "AttendanceRecordStatus" ADD VALUE 'absent';

-- CreateEnum
CREATE TYPE "AttendanceMarkSource" AS ENUM ('qr', 'admin');

-- AlterTable
ALTER TABLE "attendance_records" ALTER COLUMN "latitude" DROP NOT NULL;
ALTER TABLE "attendance_records" ALTER COLUMN "longitude" DROP NOT NULL;
ALTER TABLE "attendance_records" ALTER COLUMN "distance_meters" DROP NOT NULL;
ALTER TABLE "attendance_records" ADD COLUMN "source" "AttendanceMarkSource" NOT NULL DEFAULT 'qr';
ALTER TABLE "attendance_records" ADD COLUMN "marked_by_admin_id" TEXT;

-- CreateIndex
CREATE INDEX "attendance_records_marked_by_admin_id_idx" ON "attendance_records"("marked_by_admin_id");

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_marked_by_admin_id_fkey" FOREIGN KEY ("marked_by_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
