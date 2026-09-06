# Fresh DISHA setup on VPS (beside running legacy)

> **Superseded for production cutover.** Use [`DISHA_PRODUCTION_DEPLOY.md`](./DISHA_PRODUCTION_DEPLOY.md) to go live and [`LEGACY_ROLLBACK.md`](./LEGACY_ROLLBACK.md) to return to `hosting`. This file is kept for historical / alternate detail only. Production import now **preserves** copied passwords by default (not `Test@1234`).

Use this when:

- Legacy induction is **already running** on the hosting branch / legacy ports (do not stop or recreate it).
- You pulled the DISHA branch onto the VPS.
- DISHA Docker stack is **not** up yet (no DISHA Postgres / Redis / CloudBeaver).
- You need to **copy** legacy production data into DISHA, run dual-college PGDM backfill, and seed the catalog (`seed-disha.ts`) — **without writing to legacy**.

Legacy stays read-only for this procedure (dump / data-only copy only). DISHA uses host ports **5435** (Postgres), **6380** (Redis), **8979** (CloudBeaver).

---

## Critical warnings

1. **`db:import-prod` never writes to legacy** — it only `pg_dump`s from `induction-postgres` and loads into DISHA. There is no DROP/restore of legacy in this script.
2. **Never** run `npm run prisma:seed:dummy` on production.
3. **Never** use `BACKFILL_FORCE_ASM_PGDM` / `--force-asm` for this cutover (collapses colleges to ASM).
4. Do **not** change legacy `docker-compose.yml` or stop legacy containers for this setup.

---

## What you get when finished

| Item | Result |
|------|--------|
| Legacy | Untouched, still serving on legacy ports |
| DISHA DB | Legacy rows + PGDM cloned under **IBMR** and **IIBR** |
| Catalog | IBMR/IPS MBA/MCA courses, groups, settings, campus presets (`seed:catalog`) |
| Students | Passwords preserved from legacy (default import) |
| Legacy admins / mentors / chairman | Same passwords and roles as in the dump |
| New login | `superadmin@disha.internal` / `SuperAdmin@123` (`super_admin`) |
| Admin filter | **PGDM → IBMR** and **PGDM → IIBR** both show full program data |

---

## Ports (side by side)

| Stack | Service | Typical host port |
|-------|---------|-------------------|
| Legacy (hosting) | Postgres | **5433** (or whatever hosting compose uses) |
| Legacy | Redis | **6379** (typical) |
| DISHA | Postgres `disha-induction-postgres` | **5435** |
| DISHA | Redis `disha-induction-redis` | **6380** |
| DISHA | CloudBeaver | **8979** |

Confirm 5435 / 6380 / 8979 are free before starting DISHA:

```bash
ss -lptn | grep -E '5435|6380|8979' || true
# or: sudo lsof -i :5435 -i :6380 -i :8979
```

---

## Prerequisites checklist

- [ ] SSH on VPS; DISHA branch checked out (code already pulled).
- [ ] Legacy container running and healthy (usually `induction-postgres`).
- [ ] Docker + Docker Compose available.
- [ ] Node.js matching `api/package.json` engines (18–24).
- [ ] You know the legacy DB user/db names (defaults below: `induction` / `induction`).
- [ ] Repo path on VPS (example: `/var/www/html/PGDM` — adjust all commands).

```bash
# Confirm legacy is up (adjust name if different)
docker ps --filter name=induction-postgres
docker exec induction-postgres pg_isready -U induction -d induction
```

---

## Step-by-step

### 0. Set working directory

```bash
cd /var/www/html/PGDM   # ← your DISHA checkout path
pwd
git status
git branch              # confirm DISHA branch
```

### 1. Read-only backup of legacy (safety dump)

Does **not** modify legacy. Keep this file outside the web root if possible.

```bash
mkdir -p ~/pg_backups/$(date +%F)
docker exec induction-postgres pg_dump -U induction -d induction \
  > ~/pg_backups/$(date +%F)/induction_$(date +%H%M%S).sql
ls -lh ~/pg_backups/$(date +%F)/
```

If the dump is empty or tiny, stop and fix before continuing.

### 2. Create DISHA env files (strong secrets)

**Repo root** (Compose + CloudBeaver):

```bash
cp .env.prod.example .env
nano .env
```

Set at least:

- `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` (defaults: `disha` / strong password / `disha_induction`)
- `CLOUDBEAVER_ADMIN_PASSWORD` (strong)
- `CLOUDBEAVER_SERVER_URL` to your real API CloudBeaver URL when known

**API:**

```bash
cp api/.env.prod.example api/.env.prod
nano api/.env.prod
```

Set at least:

- `DATABASE_URL=postgresql://disha:YOUR_STRONG_PASSWORD@127.0.0.1:5435/disha_induction?schema=public`  
  (password must match root `.env` `POSTGRES_PASSWORD`)
- `JWT_SECRET` (long random, ≥ 32 chars)
- `CORS_ORIGIN`, `STUDENT_APP_URL`, `ADMIN_APP_URL` (your real HTTPS origins)
- `REDIS_URL=redis://127.0.0.1:6380`
- `HOST=127.0.0.1`, `PORT=3001`
- `CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8979`

Symlink or copy for tools that load `.env` / `.env.dev` if your process manager expects a specific name — Prisma load-env prefers `.env.prod` when `NODE_ENV=production`.

### 3. Start DISHA containers only

```bash
npm run db:stack:up
# Postgres + Redis + CloudBeaver (DISHA compose files only)

docker ps --filter name=disha-induction
docker exec disha-induction-postgres pg_isready -U disha -d disha_induction
```

Wait until Postgres is healthy. **Do not** run legacy `docker compose down`.

### 4. Install API deps and migrate DISHA schema

```bash
cd api
npm ci
export NODE_ENV=production
# Ensure migrate hits DISHA (5435), not legacy:
grep DATABASE_URL .env.prod

npx prisma migrate deploy
npx prisma migrate status
cd ..
```

### 5. Copy legacy → DISHA + backfill + auth + catalog

`db:import-prod` **only reads** legacy (`pg_dump --data-only`) and **only writes** DISHA.

This will:

1. Migrate DISHA (again if needed)
2. Truncate DISHA data tables (keeps `_prisma_migrations`)
3. `pg_dump --data-only` from **live** `induction-postgres` (read-only) → load into DISHA
4. `BACKFILL_CLONE_PER_COLLEGE=1` (PGDM under IBMR + IIBR with full content clone)
5. Students → passwords **preserved**; upsert `superadmin@disha.internal`
6. `prisma:seed:catalog` (IBMR/IPS MBA/MCA)

```bash
cd /var/www/html/PGDM

# Production Node + allow post-import / catalog guards
export NODE_ENV=production
export DISHA_IMPORT_OK=1

# Import orchestrator loads api env via child processes; ensure api/.env.prod is correct.
npm run db:import-prod
```

Optional dry-run first:

```bash
npm run db:import-prod -- --dry-run
```

Expected log themes: wipe DISHA → copy → clone PGDM per college → post-import → catalog → verify with per-college quiz/session counts.

### 6. Manual verify (recommended)

```bash
docker exec disha-induction-postgres psql -U disha -d disha_induction -c "
SELECT col.name AS college, c.code AS course,
       count(DISTINCT s.id) AS students,
       (SELECT count(*) FROM quizzes q WHERE q.course_id = c.id) AS quizzes,
       (SELECT count(*) FROM attendance_sessions a WHERE a.course_id = c.id) AS sessions
FROM courses c
JOIN colleges col ON col.id = c.college_id
LEFT JOIN students s ON s.course_id = c.id
GROUP BY col.name, c.code, c.id
ORDER BY col.name, c.code;
"

docker exec disha-induction-postgres psql -U disha -d disha_induction -t -A -c \
  "SELECT email, role FROM admin_users WHERE email = 'superadmin@disha.internal';"
```

Checks:

- IBMR/PGDM and IIBR/PGDM both have students **and** non-zero quizzes/sessions (when legacy had them).
- No student/course college mismatch (backfill verify already prints this).
- `superadmin@disha.internal` → `super_admin`.

Confirm legacy still up:

```bash
docker exec induction-postgres pg_isready -U induction -d induction
docker exec induction-postgres psql -U induction -d induction -t -A -c "SELECT count(*) FROM students;"
```

### 7. Run API / frontends against DISHA

Point the DISHA API process at `api/.env.prod` (`DATABASE_URL` → **5435**, `REDIS_URL` → **6380**). Rebuild and serve admin/student if this is a new DISHA deployment path. Restart only the **DISHA** API process — leave the legacy hosting API alone until you intentionally cut traffic over.

Smoke test:

1. Login `superadmin@disha.internal` / `SuperAdmin@123`
2. Program filter: **PGDM → IBMR** and **PGDM → IIBR** — students, quizzes, attendance, reports
3. One legacy admin login (legacy password)
4. One student login (legacy password)

---

## After go-live (optional)

- Rotate student passwords or force `must_change_password` if `Test@1234` must not remain long-term.
- Keep `~/pg_backups/...` until DISHA is stable.
- Keep legacy read-only / available for rollback for 7–14 days.
- Do **not** delete legacy volumes until stakeholders sign off.

---

## Known issues and fixes

### 1. Accidental manual DROP of legacy (not via import script)

**Symptom:** Legacy app down; empty or missing `induction` DB.

**Cause:** Manual `DROP DATABASE` / wrong compose `down -v` / disaster-recovery restore aimed at the wrong container — **not** `db:import-prod` (that script cannot drop legacy).

**Fix:** Restore from the dump taken in step 1 (see `deploy/DATABASE_BACKUP_RESTORE.md`). Never run manual DROP against live VPS legacy.

### 2. Port already in use (5435 / 6380 / 8979)

**Symptom:** `db:stack:up` fails; container exits; bind error in logs.

**Cause:** Another process or old DISHA container holds the port.

**Fix:**

```bash
docker ps -a --filter name=disha-induction
ss -lptn | grep -E '5435|6380|8979'
# Stop only DISHA containers, never legacy:
npm run db:stack:down
# Resolve conflict, then:
npm run db:stack:up
```

Do **not** change compose ports in this procedure unless you also change every env URL.

### 3. `DATABASE_URL` password ≠ Compose `POSTGRES_PASSWORD`

**Symptom:** migrate/import fails with auth error for user `disha`.

**Fix:** Align root `.env` `POSTGRES_*` with `api/.env.prod` `DATABASE_URL`. Recreate DISHA volume only if the cluster was initialized with the wrong password (destructive to DISHA data only):

```bash
npm run db:stack:down
docker volume rm disha-induction-postgres-data   # DISHA volume only
npm run db:stack:up
# re-run migrate + import
```

### 4. `post-import` / `seed:catalog` refuse under `NODE_ENV=production`

**Symptom:** Error mentioning `DISHA_IMPORT_OK=1`.

**Fix:**

```bash
export NODE_ENV=production
export DISHA_IMPORT_OK=1
# re-run the failing command, or full:
npm run db:import-prod
```

### 5. Import refuses “remote/production” `DATABASE_URL`

**Symptom:** `DATABASE_URL looks like a remote/production database. Refusing to run.`

**Cause:** Host string matches blocked patterns (`production`, cloud providers, etc.).

**Fix:** Use loopback DISHA URL only, e.g. `127.0.0.1:5435` / `localhost:5435`. Do not point the import script at a remote managed DB hostname.

### 6. Data-only copy / `psql` errors (column mismatch)

**Symptom:** Copy step fails with missing/extra column errors.

**Cause:** Legacy schema and DISHA migrations out of sync (DISHA not migrated, or dump much older/newer than branch).

**Fix:**

```bash
cd api && npx prisma migrate status
npx prisma migrate deploy
cd ..
# Retry import
```

If still failing, capture the exact `psql` error; ensure DISHA branch migrations match the code you pulled.

### 7. Backfill: IBMR has students but 0 quizzes/sessions

**Symptom:** IIBR/PGDM full; IBMR/PGDM empty content.

**Cause:** Old preserve-college backfill or `--force-asm` / wrong env.

**Fix:** Re-run import with default clone mode (no `--force-asm`):

```bash
export DISHA_IMPORT_OK=1
npm run db:import-prod
```

Confirm logs say `clone PGDM per college`, not `FORCE ASM`.

### 8. Backfill: “No shared (courseId=null) program entities”

**Symptom:** Clone backfill throws immediately.

**Cause:** Content already assigned to a course (previous ASM force import), or copy failed so DISHA is empty/partial.

**Fix:** Wipe DISHA data and re-copy from legacy via `npm run db:import-prod` (import truncates DISHA only). Do not wipe legacy.

### 9. Backfill: “No students with collegeId”

**Symptom:** Clone backfill fails.

**Cause:** Legacy students missing `college_id` (unexpected for current prod).

**Fix:** Inspect legacy:  
`docker exec induction-postgres psql -U induction -d induction -c "SELECT college_id, count(*) FROM students GROUP BY 1;"`  
Fix data in a **copy** first; do not invent colleges on live legacy during cutover.

### 10. `superadmin@disha.internal` missing after import

**Symptom:** Verify step fails.

**Fix:**

```bash
cd api
export NODE_ENV=production DISHA_IMPORT_OK=1
npm run prisma:post-import-prod
```

### 11. Catalog seed changed PGDM student count / aborted

**Symptom:** `PGDM student count changed` error from `seed-disha.ts`.

**Cause:** Unexpected writes to PGDM students during catalog run.

**Fix:** Re-run `npm run db:import-prod` to restore a clean DISHA state; file a bug if reproducible. Catalog must be additive only.

### 12. Legacy and DISHA Compose project name confusion

**Symptom:** `docker compose down` stops the wrong stack.

**Fix:** Always use DISHA scripts from the DISHA checkout:

- `npm run db:stack:up` / `db:stack:down` → DISHA only  
Never run hosting-branch compose `down` from the wrong directory.

### 13. Students cannot log in with old passwords

**Expected:** Default post-import **preserves** student passwords. Admins keep legacy passwords. If `--reset-student-passwords` was used (local only), students are `Test@1234`.

### 14. CloudBeaver not reachable

**Symptom:** Browser cannot open CB on 8979 / via API proxy.

**Fix:** Confirm container `disha-induction-cloudbeaver` is up; API `CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8979`; nginx proxies `/cloudbeaver/` to the API if that is your prod pattern. First login: root `.env` `CLOUDBEAVER_ADMIN_USER` / `CLOUDBEAVER_ADMIN_PASSWORD`.

### 15. Both containers required for import

**Symptom:** `Legacy container "induction-postgres" is not running`.

**Cause:** Import always reads from `induction-postgres` (read-only source).

**Fix:** Start legacy stack (hosting) so the container is up; do not recreate/wipe it. Then start DISHA and retry.

---

## Command cheat sheet

```bash
# DISHA stack
npm run db:stack:up
npm run db:stack:down          # DISHA only — safe for legacy

# VPS / local import (legacy read-only; writes DISHA only)
export NODE_ENV=production DISHA_IMPORT_OK=1
npm run db:import-prod

# Forbidden on production
# cd api && npm run prisma:seed:dummy
```

---

## Related docs

- [`to-do/database-migration.md`](../to-do/database-migration.md) — short Dev vs Prod summary  
- [`deploy/DISHA_MULTI_COLLEGE_CUTOVER.md`](./DISHA_MULTI_COLLEGE_CUTOVER.md) — broader cutover / rollback  
- [`deploy/LOCAL_DEV.md`](./LOCAL_DEV.md) — local import (legacy read-only)  
- [`deploy/DATABASE_BACKUP_RESTORE.md`](./DATABASE_BACKUP_RESTORE.md) — legacy backup/restore if you need to recover legacy  
