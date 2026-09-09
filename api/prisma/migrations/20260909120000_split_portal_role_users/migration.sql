-- Split portal roles into role-specific user tables.
-- Preserves UUIDs and password hashes; remaps auth_sessions FKs.

-- Abort if login emails collide across identity tables (students vs portal roles).
DO $$
DECLARE
  collision_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO collision_count
  FROM (
    SELECT lower(trim(email)) AS e FROM students
    INTERSECT
    SELECT lower(trim(email)) FROM admin_users
  ) x;
  IF collision_count > 0 THEN
    RAISE EXCEPTION 'Cannot split portal users: % email(s) collide between students and admin_users', collision_count;
  END IF;
END $$;

-- CreateTable: mentor_users
CREATE TABLE "mentor_users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "group_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "session_version" INTEGER NOT NULL DEFAULT 0,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mentor_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable: hod_users
CREATE TABLE "hod_users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "course_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "session_version" INTEGER NOT NULL DEFAULT 0,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hod_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable: chairman_users
CREATE TABLE "chairman_users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "session_version" INTEGER NOT NULL DEFAULT 0,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chairman_users_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mentor_users_email_key" ON "mentor_users"("email");
CREATE UNIQUE INDEX "mentor_users_group_id_key" ON "mentor_users"("group_id");
CREATE UNIQUE INDEX "hod_users_email_key" ON "hod_users"("email");
CREATE INDEX "hod_users_course_id_idx" ON "hod_users"("course_id");
CREATE UNIQUE INDEX "chairman_users_email_key" ON "chairman_users"("email");

ALTER TABLE "mentor_users" ADD CONSTRAINT "mentor_users_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "hod_users" ADD CONSTRAINT "hod_users_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Copy mentors / hods / chairmen with same ids
INSERT INTO "mentor_users" (
  "id", "email", "password_hash", "name", "group_id",
  "is_active", "must_change_password", "session_version", "last_login_at", "created_at", "updated_at"
)
SELECT
  "id", "email", "password_hash", "name", "group_id",
  "is_active", "must_change_password", "session_version", "last_login_at", "created_at", "updated_at"
FROM "admin_users"
WHERE "role" = 'mentor';

INSERT INTO "hod_users" (
  "id", "email", "password_hash", "name", "course_id",
  "is_active", "must_change_password", "session_version", "last_login_at", "created_at", "updated_at"
)
SELECT
  "id", "email", "password_hash", "name", "course_id",
  "is_active", "must_change_password", "session_version", "last_login_at", "created_at", "updated_at"
FROM "admin_users"
WHERE "role" = 'hod';

INSERT INTO "chairman_users" (
  "id", "email", "password_hash", "name",
  "is_active", "must_change_password", "session_version", "last_login_at", "created_at", "updated_at"
)
SELECT
  "id", "email", "password_hash", "name",
  "is_active", "must_change_password", "session_version", "last_login_at", "created_at", "updated_at"
FROM "admin_users"
WHERE "role" = 'chairman';

-- AuthSession: add role-specific FKs
ALTER TABLE "auth_sessions" ADD COLUMN "mentor_user_id" TEXT;
ALTER TABLE "auth_sessions" ADD COLUMN "hod_user_id" TEXT;
ALTER TABLE "auth_sessions" ADD COLUMN "chairman_user_id" TEXT;

-- Remap sessions for moved users (same uuid)
UPDATE "auth_sessions" AS s
SET "mentor_user_id" = s."admin_user_id",
    "admin_user_id" = NULL
FROM "mentor_users" AS m
WHERE s."admin_user_id" = m."id";

UPDATE "auth_sessions" AS s
SET "hod_user_id" = s."admin_user_id",
    "admin_user_id" = NULL
FROM "hod_users" AS h
WHERE s."admin_user_id" = h."id";

UPDATE "auth_sessions" AS s
SET "chairman_user_id" = s."admin_user_id",
    "admin_user_id" = NULL
FROM "chairman_users" AS c
WHERE s."admin_user_id" = c."id";

-- Drop historical action FKs temporarily if any moved users were referenced
-- (attendance/QR/quiz should only be admin/super_admin; clear if orphaned after delete)
UPDATE "attendance_records"
SET "marked_by_admin_id" = NULL
WHERE "marked_by_admin_id" IN (SELECT "id" FROM "mentor_users"
  UNION SELECT "id" FROM "hod_users"
  UNION SELECT "id" FROM "chairman_users");

UPDATE "attendance_qr_tokens"
SET "issued_by_admin_id" = NULL
WHERE "issued_by_admin_id" IN (SELECT "id" FROM "mentor_users"
  UNION SELECT "id" FROM "hod_users"
  UNION SELECT "id" FROM "chairman_users");

UPDATE "quiz_attempts"
SET "disqualified_by_admin_id" = NULL
WHERE "disqualified_by_admin_id" IN (SELECT "id" FROM "mentor_users"
  UNION SELECT "id" FROM "hod_users"
  UNION SELECT "id" FROM "chairman_users");

-- Remove migrated rows from admin_users
DELETE FROM "admin_users" WHERE "role" IN ('mentor', 'hod', 'chairman');

-- Trim admin_users: drop group_id
ALTER TABLE "admin_users" DROP CONSTRAINT IF EXISTS "admin_users_group_id_fkey";
DROP INDEX IF EXISTS "admin_users_group_id_key";
ALTER TABLE "admin_users" DROP COLUMN IF EXISTS "group_id";

-- Constrain remaining admin_users roles
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_role_admin_or_super_admin_check"
  CHECK ("role" IN ('admin', 'super_admin'));

-- AuthSession FKs + indexes
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_mentor_user_id_fkey"
  FOREIGN KEY ("mentor_user_id") REFERENCES "mentor_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_hod_user_id_fkey"
  FOREIGN KEY ("hod_user_id") REFERENCES "hod_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_chairman_user_id_fkey"
  FOREIGN KEY ("chairman_user_id") REFERENCES "chairman_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "auth_sessions_mentor_user_id_idx" ON "auth_sessions"("mentor_user_id");
CREATE INDEX "auth_sessions_hod_user_id_idx" ON "auth_sessions"("hod_user_id");
CREATE INDEX "auth_sessions_chairman_user_id_idx" ON "auth_sessions"("chairman_user_id");

-- Exactly one subject FK
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_exactly_one_subject_check" CHECK (
  (
    (CASE WHEN "admin_user_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "mentor_user_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "hod_user_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "chairman_user_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "student_id" IS NOT NULL THEN 1 ELSE 0 END)
  ) = 1
);

-- Global login-email uniqueness across identity tables
CREATE OR REPLACE FUNCTION enforce_global_login_email_unique()
RETURNS TRIGGER AS $$
DECLARE
  normalized TEXT;
  hits INTEGER := 0;
BEGIN
  IF NEW.email IS NULL THEN
    RETURN NEW;
  END IF;
  normalized := lower(trim(NEW.email));

  SELECT COUNT(*) INTO hits FROM (
    SELECT 1 FROM students
      WHERE lower(trim(email)) = normalized
        AND (TG_TABLE_NAME <> 'students' OR id <> NEW.id)
    UNION ALL
    SELECT 1 FROM admin_users
      WHERE lower(trim(email)) = normalized
        AND (TG_TABLE_NAME <> 'admin_users' OR id <> NEW.id)
    UNION ALL
    SELECT 1 FROM mentor_users
      WHERE lower(trim(email)) = normalized
        AND (TG_TABLE_NAME <> 'mentor_users' OR id <> NEW.id)
    UNION ALL
    SELECT 1 FROM hod_users
      WHERE lower(trim(email)) = normalized
        AND (TG_TABLE_NAME <> 'hod_users' OR id <> NEW.id)
    UNION ALL
    SELECT 1 FROM chairman_users
      WHERE lower(trim(email)) = normalized
        AND (TG_TABLE_NAME <> 'chairman_users' OR id <> NEW.id)
  ) c;

  IF hits > 0 THEN
    RAISE EXCEPTION 'DUPLICATE_LOGIN_EMAIL:%', normalized
      USING ERRCODE = 'unique_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER students_global_login_email_unique
  BEFORE INSERT OR UPDATE OF email ON students
  FOR EACH ROW EXECUTE PROCEDURE enforce_global_login_email_unique();

CREATE TRIGGER admin_users_global_login_email_unique
  BEFORE INSERT OR UPDATE OF email ON admin_users
  FOR EACH ROW EXECUTE PROCEDURE enforce_global_login_email_unique();

CREATE TRIGGER mentor_users_global_login_email_unique
  BEFORE INSERT OR UPDATE OF email ON mentor_users
  FOR EACH ROW EXECUTE PROCEDURE enforce_global_login_email_unique();

CREATE TRIGGER hod_users_global_login_email_unique
  BEFORE INSERT OR UPDATE OF email ON hod_users
  FOR EACH ROW EXECUTE PROCEDURE enforce_global_login_email_unique();

CREATE TRIGGER chairman_users_global_login_email_unique
  BEFORE INSERT OR UPDATE OF email ON chairman_users
  FOR EACH ROW EXECUTE PROCEDURE enforce_global_login_email_unique();
