# Temporary Dummy Database for Screenshots

This tool anonymizes a real PostgreSQL dump so you can safely load it into your local dev database, take LinkedIn screenshots, and then restore your real dev data.

No real PII or production credentials are committed to the repo.

## What it does

The script `anonymize-dummy-sql.mjs` reads a PostgreSQL dump produced by `pg_dump`, rewrites sensitive rows inside `COPY` blocks, and writes a new dump file. It does not touch the original dump.

Sensitive data replaced:

| Table | Columns | Replacement rule |
| --- | --- | --- |
| `students` | `email`, `college_email`, `phone`, `full_name`, `first_name`, `last_name`, `medical_condition`, `emergency_contact_*`, `chairman_video_url` | Dummy emails/names/phones; real blob URLs removed |
| `students` | `password_hash` | Same bcrypt hash for every student (default `Test@1234`) |
| `admin_users` | `email`, `name`, `password_hash` | Dummy emails/names; same bcrypt hash (default `Admin@1234`) |
| `attendance_records` | `latitude`, `longitude`, `accuracy`, `distance_meters` | Set to `NULL` |
| `reflection_answers` | `text`, `review_notes` | Generic dummy text |
| `auth_sessions` | all rows | Removed entirely |
| `audit_events` | all rows | Removed entirely |

All IDs, foreign keys, groups, quizzes, scores, and timestamps stay intact so the app still works for screenshots.

## Prerequisites

- Node.js installed at the repo root (already required by `engines` in `package.json`)
- `bcryptjs` is installed as a root dev dependency by the script setup
- A real PostgreSQL dump file (kept outside the repo)
- Local Docker Postgres running (`induction-postgres` container)

## One-time setup

`bcryptjs` was added to the root `package.json` when this tool was installed. If you ever need to reinstall:

```bash
npm install --save-dev bcryptjs
```

## Full workflow

### 1. Keep the real dump outside the repo

Move the real dump to a folder outside the project, for example:

```text
C:\Users\DIVINE\pg_backups\induction_2026-08-25.sql
```

The file `dummy-data.sql` at the repo root is now gitignored, but it is currently tracked in git and contains real PII. Do not commit it.

### 2. Generate the anonymized dump

```bash
cd "d:\Code\PGDM Induction Program"
node scripts/anonymize-dummy-sql.mjs \
  --in C:\Users\DIVINE\pg_backups\induction_2026-08-25.sql \
  --out C:\Users\DIVINE\pg_backups\induction_dummy.sql \
  --student-password Test@1234 \
  --admin-password Admin@1234
```

Flags:

| Flag | Default | Description |
| --- | --- | --- |
| `--in` | required | Path to the real PostgreSQL dump |
| `--out` | required | Where to write the anonymized dump |
| `--student-password` | `Test@1234` | Password every student will have |
| `--admin-password` | `Admin@1234` | Password every admin/mentor/chairman will have |
| `--skip-geo` | `true` | Blank `latitude`/`longitude` in attendance records |
| `--skip-audit` | `true` | Remove all `audit_events` rows |
| `--skip-sessions` | `true` | Remove all `auth_sessions` rows |

The script prints a summary and the login credentials to use.

### 3. Back up the current local dev database

```powershell
mkdir $env:USERPROFILE\pg_backups -Force
docker exec induction-postgres pg_dump -U induction -d induction > $env:USERPROFILE\pg_backups\induction_dev_backup.sql
```

### 4. Wipe dev DB and restore the dummy data

```powershell
cd "d:\Code\PGDM Induction Program"
docker exec -i induction-postgres psql -U induction -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'induction' AND pid <> pg_backend_pid();"
docker exec -i induction-postgres psql -U induction -d postgres -c "DROP DATABASE IF EXISTS induction;"
docker exec -i induction-postgres psql -U induction -d postgres -c "CREATE DATABASE induction;"
cmd.exe /c "docker exec -i induction-postgres psql -U induction -d induction < C:\Users\DIVINE\pg_backups\induction_dummy.sql"
```

### 5. Apply any pending local migrations

If your local code has migrations that the dump does not include:

```powershell
cd "d:\Code\PGDM Induction Program\api"
npx prisma migrate deploy
```

Restart the local API if it is running.

### 6. Capture screenshots

Log in with the dummy credentials:

| Role | Email | Password |
| --- | --- | --- |
| Student | `student1@example.local` | `Test@1234` |
| Admin | `admin1@example.local` | `Admin@1234` |
| Mentor | `mentor1@example.local` | `Admin@1234` |
| Chairman | `chairman@example.local` | `Admin@1234` |

Then run the existing screenshot scripts:

```bash
npm run screenshots:auth -- --app student
npm run screenshots:auth -- --app admin
npm run screenshots -- --out "D:/LinkedIn/induction-shots"
```

### 7. Restore the real dev database

```powershell
cd "d:\Code\PGDM Induction Program"
docker exec -i induction-postgres psql -U induction -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'induction' AND pid <> pg_backend_pid();"
docker exec -i induction-postgres psql -U induction -d postgres -c "DROP DATABASE IF EXISTS induction;"
docker exec -i induction-postgres psql -U induction -d postgres -c "CREATE DATABASE induction;"
cmd.exe /c "docker exec -i induction-postgres psql -U induction -d induction < %USERPROFILE%\pg_backups\induction_dev_backup.sql"
```

Restart the local API after restore.

### 8. Clean up

Delete the dummy and backup SQL files when you are done:

```powershell
Remove-Item C:\Users\DIVINE\pg_backups\induction_dummy.sql
Remove-Item $env:USERPROFILE\pg_backups\induction_dev_backup.sql
```

## Important notes

- The original dump is never modified.
- The anonymized dump still contains real-looking quiz content, group names, and scores. Only personal data is replaced.
- Do not commit any `.sql` dump file to the repo. They are gitignored at the root and under `scripts/`.
- `api/prisma/migrations/**/*.sql` files are still tracked because they are not at the repo root.
- If `dummy-data.sql` is already in git history, you must remove it from history separately (git filter-repo or `git rm --cached`) so it is not pushed.
