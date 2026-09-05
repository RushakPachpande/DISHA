-- AlterEnum
ALTER TYPE "AdminRole" ADD VALUE 'super_admin';

-- AlterTable
ALTER TABLE "admin_users" ADD COLUMN "course_id" TEXT;

-- CreateIndex
CREATE INDEX "admin_users_course_id_idx" ON "admin_users"("course_id");

-- AddForeignKey
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
