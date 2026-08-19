-- AlterTable
ALTER TABLE "students" ADD COLUMN "is_ghost" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "students_is_ghost_idx" ON "students"("is_ghost");
