# Clone production Postgres into local Docker

> **Manual operator procedure only.** Not wired to any npm script (`db:import-prod` never DROPs or restores legacy). Do **not** run the DROP/CREATE steps below against **VPS live legacy**. Use only on a disposable local `induction-postgres` clone if you personally choose to reload it from a dump file.

Copy the live Induction database onto this machine so local/dev testing uses real production rows (students, quizzes, attendance, reflections). The dump stays **outside git**. Production is not modified except for a read-only `pg_dump`.

This is **not** the archived wipe seed (`api/prisma/archive/wipe-seed.ts`). That script deletes the clone. Do not run it after these steps.

Uploaded files under `api/media/` are not in the SQL dump. Copy those separately if a feature needs the actual files.

VPS restore after a wipe is a different workflow: [`DATABASE_BACKUP_RESTORE.md`](DATABASE_BACKUP_RESTORE.md).

---

## What you are targeting

| | Production (VPS) | Local / dev |
|---|---|---|
| Container | `induction-postgres` | `induction-postgres` |
| User / database | `induction` / `induction` | `induction` / `induction` |
| Host port | `127.0.0.1:5433` | `127.0.0.1:5433` |

Do not dump LevelUP Postgres (host **5432**).

---

## 1. Backup production as SQL (SSH on the VPS)

Do **not** use `~/apps/postgres-backup-restore/backup_pg.sh` for this. It fails under `sh`, mis-detects containers, and `docker exec -t` can corrupt the dump with `\r`.

```bash
docker ps --filter name=induction-postgres
docker exec induction-postgres pg_isready -U induction -d induction
```

Expect the container listed and `accepting connections`. Then:

```bash
mkdir -p ~/pg_backups/$(date +%F)
docker exec induction-postgres pg_dump -U induction -d induction \
  > ~/pg_backups/$(date +%F)/induction_$(date +%H%M%S).sql
ls -lh ~/pg_backups/$(date +%F)/
```

Write down the full path, for example:

`/home/BizWiz_User/pg_backups/2026-08-20/induction_073913.sql`

The file must **not** be 0 bytes. A few hundred KB or more is normal once students exist.

Optional check (does not restore anything):

```bash
head -n 20 ~/pg_backups/YYYY-MM-DD/induction_HHMMSS.sql
```

First lines should mention a PostgreSQL dump / `pg_dump`.

---

## 2. Copy the dump to this machine

Keep it **outside** the git repo (not under `d:\Code\PGDM Induction Program`). The dump contains student PII and password hashes.

### Option A — `scp` (preferred)

PowerShell on this PC:

```powershell
mkdir $env:USERPROFILE\pg_backups
scp BizWiz_User@YOUR_VPS:~/pg_backups/2026-08-20/induction_073913.sql $env:USERPROFILE\pg_backups\
dir $env:USERPROFILE\pg_backups
```

Replace `YOUR_VPS`, the date folder, and the filename with the values from step 1.

### Option B — RDP file copy

Copy the `.sql` file itself (Explorer / RDP drive), not clipboard paste into Notepad. Clipboard paste can truncate or corrupt the file.

If it landed on OneDrive (spaces in the path), copy it to a simple path before restore:

```powershell
Copy-Item "C:\Users\DIVINE\OneDrive - ASM\Desktop\induction_073913.sql" "C:\Users\DIVINE\induction_073913.sql"
dir C:\Users\DIVINE\induction_073913.sql
```

Size on this PC must match the VPS (for example **903K**).

---

## 3. Load the SQL into local Docker (dev)

This **drops and recreates** the local `induction` database only. Production is untouched.

### 3a. Confirm local Postgres

```powershell
docker ps --filter name=induction-postgres
```

If nothing is listed:

```powershell
cd "d:\Code\PGDM Induction Program"
docker compose up -d db
```

Wait until `induction-postgres` is listed, then continue.

### 3b. Recreate the local database

```powershell
docker exec -i induction-postgres psql -U induction -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'induction' AND pid <> pg_backend_pid();"
docker exec -i induction-postgres psql -U induction -d postgres -c "DROP DATABASE IF EXISTS induction;"
docker exec -i induction-postgres psql -U induction -d postgres -c "CREATE DATABASE induction;"
```

### 3c. Restore

Use a path **without spaces**. Example after copying to `C:\Users\DIVINE\`:

```powershell
cmd.exe /c "docker exec -i induction-postgres psql -U induction -d induction < C:\Users\DIVINE\induction_073913.sql"
```

`SET` / `CREATE` / `COPY` / `ALTER` output is normal. A flood of `ERROR` at the start usually means a bad path or a truncated dump.

If the file is still under `%USERPROFILE%\pg_backups\`:

```powershell
cmd.exe /c "docker exec -i induction-postgres psql -U induction -d induction < %USERPROFILE%\pg_backups\induction_073913.sql"
```

### 3d. Confirm row counts

```powershell
docker exec induction-postgres psql -U induction -d induction -c "SELECT count(*) FROM students;"
docker exec induction-postgres psql -U induction -d induction -c "SELECT count(*) FROM quiz_attempts;"
```

Those should look like production, not the tiny local seed.

### 3e. Apply migrations that exist only on this laptop

If local code has Prisma migrations that production has not applied yet:

```powershell
cd "d:\Code\PGDM Induction Program\api"
npx prisma migrate deploy
```

Restart the local API if it is already running (`npm run dev` in `api/`). Log in with production student/admin emails and passwords.

---

## Do not

- Commit the `.sql` file, put it under the repo, or convert it to a TypeScript seed
- Run the archived wipe seed or `npx prisma migrate reset --force` after the restore (they wipe the clone)
- Run `restore_pg.sh` / `DROP DATABASE` on the **VPS**
- Choose “backup all databases” if another Postgres container might be in scope
- Use `docker exec -t` when dumping (TTY adds `\r` and breaks restore)
- Use `sh backup_pg.sh` — that script needs `bash`, and even then the name-check is unreliable

---

## Optional — reset every local student password

Only after the clone is in **local** Docker, if you need one known password for testing. Do not run this against production.

See the one-off script pattern in chat history (`api/scripts/reset-student-passwords.ts`, gitignored). Password used locally for that script: `Test@1234`.
