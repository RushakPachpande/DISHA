# Temporary Dummy Database for Screenshots

This tool anonymizes a real PostgreSQL dump so you can safely load it into a **separate screenshots Postgres** (host port **5434**), take LinkedIn screenshots, and leave your normal local DB on **5433** untouched.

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
- Local Docker available (screenshots Postgres is started via `npm run db:screenshots:up`)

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

### 3. Load into the screenshots Postgres (keeps main DB on 5433 untouched)

```bash
cd "d:\Code\PGDM Induction Program"
npm run db:screenshots:up
npm run db:screenshots:load -- --sql C:\Users\DIVINE\pg_backups\induction_dummy.sql
```

Do **not** restore this dump into `induction-postgres` (5433) unless you intentionally want to replace local/dev data.

### 4. Optional migrations on the screenshots DB only

If local code has migrations the dump does not include:

```powershell
cd "d:\Code\PGDM Induction Program\api"
$env:DATABASE_URL="postgresql://induction:induction@127.0.0.1:5434/induction?schema=public"
npx prisma migrate deploy
Remove-Item Env:DATABASE_URL
```

### 5. Capture screenshots

Stop your normal API, then:

```bash
npm run api:screenshots
```

In another terminal (student + admin Vite already running):

```bash
npm run screenshots -- --out "D:/LinkedIn/induction-shots" --date-range 2026-08-19,2026-08-25
```

Dummy credentials:

| Role | Email | Password |
| --- | --- | --- |
| Student | `student1@example.local` | `Test@1234` |
| Admin | `admin1@example.local` | `Admin@1234` |
| Mentor | `mentor1@example.local` | `Admin@1234` |
| Chairman | `chairman@example.local` | `Admin@1234` |

Full capture docs: [scripts/screenshots/README.md](./screenshots/README.md).

### 6. Switch back to normal dev

1. Stop `api:screenshots` (Ctrl+C).
2. Start your normal API (`cd api && npm run dev`) — still uses **5433**.
3. Optional: `npm run db:screenshots:down`

### 7. Clean up dump files (optional)

```powershell
Remove-Item C:\Users\DIVINE\pg_backups\induction_dummy.sql
```

## Important notes

- The original dump is never modified.
- The anonymized dump still contains real-looking quiz content, group names, and scores. Only personal data is replaced.
- Screenshots use **port 5434** (`induction-postgres-screenshots`). Main local Induction stays on **5433**.
- Do not commit any `.sql` dump file to the repo. They are gitignored at the root and under `scripts/`.
- `api/prisma/migrations/**/*.sql` files are still tracked because they are not at the repo root.
- If `dummy-data.sql` is already in git history, you must remove it from history separately (git filter-repo or `git rm --cached`) so it is not pushed.
