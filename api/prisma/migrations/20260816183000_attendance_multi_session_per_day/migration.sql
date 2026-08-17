-- DropIndex
DROP INDEX "attendance_sessions_date_key";

-- CreateIndex
CREATE INDEX "attendance_sessions_date_idx" ON "attendance_sessions"("date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_sessions_date_name_key" ON "attendance_sessions"("date", "name");
