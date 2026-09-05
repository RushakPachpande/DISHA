-- AlterTable
ALTER TABLE "quiz_attempts" ADD COLUMN "disqualified" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "quiz_attempts" ADD COLUMN "disqualified_at" TIMESTAMP(3);
ALTER TABLE "quiz_attempts" ADD COLUMN "disqualified_by_admin_id" TEXT;

-- CreateIndex
CREATE INDEX "quiz_attempts_quiz_id_is_authoritative_disqualified_idx" ON "quiz_attempts"("quiz_id", "is_authoritative", "disqualified");

-- CreateIndex
CREATE INDEX "quiz_attempts_disqualified_by_admin_id_idx" ON "quiz_attempts"("disqualified_by_admin_id");

-- AddForeignKey
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_disqualified_by_admin_id_fkey" FOREIGN KEY ("disqualified_by_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
