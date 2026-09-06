# DISHA production deploy (cutover)

Canonical operator guide to put **DISHA** live on the VPS beside untouched legacy.

- **Branch:** `disha`
- **Checkout path:** `/var/www/html/PGDM2026`
- **Rollback:** see [`LEGACY_ROLLBACK.md`](./LEGACY_ROLLBACK.md)

Older notes: [`DISHA_FRESH_VPS_SETUP.md`](./DISHA_FRESH_VPS_SETUP.md) and [`DISHA_MULTI_COLLEGE_CUTOVER.md`](./DISHA_MULTI_COLLEGE_CUTOVER.md) are superseded for production cutover.

---

## Strategy: pre-stage then flip

With little or no live traffic, use a short maintenance window:

1. Backup legacy (read-only dump).
2. Start DISHA Docker (5435 / 6380 / 8979) and import data while legacy stays up.
3. Build API, start/restart `pm2` (`induction-api`) against DISHA.
4. Smoke-test on localhost.
5. Confirm nginx → `127.0.0.1:3001`, then dispatch **DISHA** Azure SWA workflows.
6. Keep legacy containers and volumes running for rollback.

Do **not** stop or wipe legacy Docker for this procedure.  
Do **not** run `npm run prisma:seed:dummy` or `db:import-prod -- --force-asm` on production.  
Do **not** use `--reset-student-passwords` on production (preserves all copied passwords).

---

## Ports (side by side)

| Stack | Service | Host port |
|-------|---------|-----------|
| Legacy (`hosting`) | Postgres (`induction-postgres`) | **5433** (or hosting compose value) |
| Legacy | Redis | **6379** (typical) |
| DISHA | Postgres `disha-induction-postgres` | **5435** |
| DISHA | Redis `disha-induction-redis` | **6380** |
| DISHA | CloudBeaver | **8979** |
| API (nginx upstream) | Node | **3001** |

---

## Prerequisites

- [ ] SSH on VPS; repo at `/var/www/html/PGDM2026` on branch **`disha`**
- [ ] Legacy container healthy (usually `induction-postgres`)
- [ ] Docker + Compose; Node 18–24
- [ ] Ports **5435 / 6380 / 8979** free
- [ ] GitHub Actions access to dispatch SWA workflows
- [ ] Strong secrets ready (DB, JWT, CloudBeaver, CORS origins)

```bash
cd /var/www/html/PGDM2026
git fetch origin
git checkout disha
git pull origin disha
git status
git branch   # expect * disha

docker ps --filter name=induction-postgres
docker exec induction-postgres pg_isready -U induction -d induction

ss -lptn | grep -E '5435|6380|8979' || true
```

---

## Step-by-step

### 1. Read-only backup of legacy

```bash
mkdir -p ~/pg_backups/$(date +%F)
docker exec induction-postgres pg_dump -U induction -d induction \
  > ~/pg_backups/$(date +%F)/induction_$(date +%H%M%S).sql
ls -lh ~/pg_backups/$(date +%F)/
```

If the dump is empty or tiny, stop and fix before continuing.

### 2. Create DISHA env files

**Repo root** (Compose + CloudBeaver):

```bash
cd /var/www/html/PGDM2026
cp .env.prod.example .env
nano .env
```

Set at least:

- `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` (defaults: `disha` / strong password / `disha_induction`)
- `CLOUDBEAVER_ADMIN_USER` / `CLOUDBEAVER_ADMIN_PASSWORD` (strong)
- `CLOUDBEAVER_SERVER_URL` to the real API CloudBeaver URL when known  
  (e.g. `https://api.pgdminduction.nextgeninnov8.com/cloudbeaver/`)

**API:**

```bash
cp api/.env.prod.example api/.env.prod
nano api/.env.prod
```

Set at least:

- `DATABASE_URL=postgresql://disha:YOUR_STRONG_PASSWORD@127.0.0.1:5435/disha_induction?schema=public`  
  (password must match root `.env` `POSTGRES_PASSWORD`)
- `JWT_SECRET` (long random, ≥ 32 chars)
- `CORS_ORIGIN`, `STUDENT_APP_URL`, `ADMIN_APP_URL` (real HTTPS Azure SWA origins)
- `REDIS_URL=redis://127.0.0.1:6380`
- `HOST=127.0.0.1`, `PORT=3001`
- `CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8979`

Prisma / production load prefers `.env.prod` when `NODE_ENV=production`. Symlink or copy to `.env` only if your tooling requires it — do not commit secrets.

### 3. Start DISHA containers only

```bash
cd /var/www/html/PGDM2026
npm run db:stack:up

docker ps --filter name=disha-induction
docker exec disha-induction-postgres pg_isready -U disha -d disha_induction
```

Wait until Postgres is healthy. **Do not** run legacy `docker compose down`.

### 4. Install API deps and migrate DISHA schema

```bash
cd /var/www/html/PGDM2026/api
npm ci
export NODE_ENV=production
grep DATABASE_URL .env.prod   # must be :5435 / disha_induction

npx prisma generate
npx prisma migrate deploy
npx prisma migrate status
cd ..
```

### 5. Copy legacy → DISHA + backfill + super_admin + catalog

`db:import-prod` **only reads** legacy and **only writes** DISHA. Default path:

1. Migrate DISHA (again if needed)
2. Truncate DISHA data tables (keeps `_prisma_migrations`)
3. `pg_dump --data-only` from live `induction-postgres` → load into DISHA
4. `BACKFILL_CLONE_PER_COLLEGE=1` (PGDM under IBMR + IIBR; students keep legacy `college_id`)
5. **Preserve** all copied passwords; upsert `superadmin@disha.internal`
6. `prisma:seed:catalog` (`seed-disha.ts` — IBMR/IPS MBA/MCA catalog)

```bash
cd /var/www/html/PGDM2026
export NODE_ENV=production
export DISHA_IMPORT_OK=1

# Optional preview:
# npm run db:import-prod -- --dry-run

npm run db:import-prod
```

**Forbidden on this cutover:**

```bash
# npm run db:import-prod -- --force-asm
# npm run db:import-prod -- --reset-student-passwords
# cd api && npm run prisma:seed:dummy
```

### 6. Verify DISHA data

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

# College mismatch must be 0
docker exec disha-induction-postgres psql -U disha -d disha_induction -t -A -c "
SELECT count(*) FROM students s
JOIN courses c ON c.id = s.course_id
WHERE s.college_id IS DISTINCT FROM c.college_id;
"

# Legacy still intact
docker exec induction-postgres pg_isready -U induction -d induction
docker exec induction-postgres psql -U induction -d induction -t -A -c "SELECT count(*) FROM students;"
```

Expect:

- IBMR/PGDM and IIBR/PGDM with students and (when legacy had them) quizzes/sessions
- `superadmin@disha.internal` → `super_admin`
- Mismatch count `0`
- Legacy student count unchanged

### 7. Build and start API with pm2

[`deploy/ecosystem.config.cjs`](./ecosystem.config.cjs) already uses `cwd: /var/www/html/PGDM2026/api` and process name `induction-api`.

```bash
cd /var/www/html/PGDM2026/api
export NODE_ENV=production
npm run build

# First time:
pm2 start ../deploy/ecosystem.config.cjs
# Or restart existing:
# pm2 restart induction-api

pm2 save
pm2 status
curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3001/api/health || \
  curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3001/ || true
```

Smoke before public flip:

1. Login `superadmin@disha.internal` / `SuperAdmin@123` (admin app against local API if needed)
2. Program filter: **PGDM → IBMR** and **PGDM → IIBR**
3. One legacy admin / one student with **original** passwords

### 8. Nginx (API domain)

Same public API host; upstream remains `127.0.0.1:3001`. Example config: [`nginx/api.pgdm.http2.conf.example`](./nginx/api.pgdm.http2.conf.example).

```bash
# If installing/updating from this tree:
sudo cp /var/www/html/PGDM2026/deploy/nginx/api.pgdm.http2.conf.example \
  /etc/nginx/conf.d/api.pgdm.http2.conf
# Edit paths/certs as needed for this VPS
sudo nginx -t
sudo systemctl reload nginx
```

Confirm `CLOUDBEAVER_UPSTREAM` and nginx `/cloudbeaver/` + `/socket.io/` locations still match the example.

### 9. Flip frontends (Azure SWA)

Use the **DISHA** workflows (pinned to branch `disha`):

- **Deploy Admin Portal to Azure SWA (DISHA)** → `.github/workflows/azure-swa-admin-disha.yml`
- **Deploy Student Portal to Azure SWA (DISHA)** → `.github/workflows/azure-swa-student-disha.yml`

Both are `workflow_dispatch`, same deployment tokens as legacy, same `VITE_API_URL` (`https://api.pgdminduction.nextgeninnov8.com`).

Do **not** run the legacy workflows (`azure-swa-admin.yml` / `azure-swa-student.yml`) for this flip — those are pinned to `hosting`.

### 10. Post-cutover

- Monitor API / pm2 logs for 24–48 hours
- Keep `~/pg_backups/...` and legacy containers for rollback (see [`LEGACY_ROLLBACK.md`](./LEGACY_ROLLBACK.md))
- Regenerate **active attendance QR sessions** after cutover (`DISHA1` + embedded `courseId`)
- Do **not** delete legacy volumes until stakeholders sign off

---

## Auth matrix (after successful cutover)

| Account | Password |
|---------|----------|
| Copied students | Unchanged from legacy |
| Legacy admins / mentors / chairman | Unchanged from legacy |
| `superadmin@disha.internal` | `SuperAdmin@123` |

Rotate the bootstrap super_admin password after first login if policy requires it.

---

## Edge cases and fixes

### 1. Accidental DROP / wipe of legacy

**Symptom:** Legacy app down; empty `induction` DB.  
**Cause:** Manual `DROP DATABASE`, wrong `compose down -v`, or restore aimed at the wrong container — **not** `db:import-prod`.  
**Fix:** Restore from the dump in step 1 ([`DATABASE_BACKUP_RESTORE.md`](./DATABASE_BACKUP_RESTORE.md)).

### 2. Port already in use (5435 / 6380 / 8979)

```bash
docker ps -a --filter name=disha-induction
ss -lptn | grep -E '5435|6380|8979'
npm run db:stack:down    # DISHA only
# Resolve conflict, then:
npm run db:stack:up
```

Do not change compose ports unless every env URL is updated.

### 3. `DATABASE_URL` password ≠ Compose `POSTGRES_PASSWORD`

Align root `.env` `POSTGRES_*` with `api/.env.prod` `DATABASE_URL`. Recreate **DISHA** volume only if the cluster was initialized with the wrong password (destroys DISHA data only):

```bash
npm run db:stack:down
docker volume rm disha-induction-postgres-data
npm run db:stack:up
# re-run migrate + import
```

### 4. `post-import` / `seed:catalog` refuse under `NODE_ENV=production`

```bash
export NODE_ENV=production
export DISHA_IMPORT_OK=1
npm run db:import-prod
```

### 5. Import refuses “remote/production” `DATABASE_URL`

Use loopback only (`127.0.0.1:5435`). Do not point the import script at a remote managed hostname.

### 6. Data-only copy / `psql` column mismatch

```bash
cd api && npx prisma migrate status && npx prisma migrate deploy && cd ..
npm run db:import-prod
```

Ensure the `disha` branch migrations match the code you pulled.

### 7. IBMR has students but 0 quizzes/sessions

Re-run import **without** `--force-asm`. Logs must say `clone PGDM per college`.

### 8. Backfill: “No shared (courseId=null) program entities”

Wipe DISHA via full `npm run db:import-prod` again (truncates DISHA only). Do not wipe legacy.

### 9. Backfill: “No students with collegeId”

Inspect legacy college_id distribution; fix in a **copy**, not by inventing colleges on live legacy during cutover.

### 10. `superadmin@disha.internal` missing

```bash
cd api
export NODE_ENV=production DISHA_IMPORT_OK=1
npm run prisma:post-import-prod
```

### 11. Catalog seed aborted (`PGDM student count changed`)

Re-run `npm run db:import-prod` for a clean DISHA state. Catalog must stay additive.

### 12. Wrong Compose stack stopped

Always use `npm run db:stack:up` / `db:stack:down` from `/var/www/html/PGDM2026`. Never run hosting-branch `compose down` from the wrong directory.

### 13. Students cannot log in with old passwords

**Expected after production import:** passwords are **preserved**.  
If someone ran `--reset-student-passwords`, students are `Test@1234` — re-import **without** that flag to restore hashes from legacy (legacy must still be intact).

### 14. CloudBeaver not reachable

Confirm `disha-induction-cloudbeaver` is up; API `CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8979`; nginx proxies `/cloudbeaver/`. Login: root `.env` `CLOUDBEAVER_ADMIN_*`.

### 15. Legacy container required for import

Import always reads `induction-postgres`. Start legacy stack; do not recreate/wipe it.

### 16. SWA still showing old UI after flip

Confirm you ran **`*-disha`** workflows (not hosting-pinned ones). Re-dispatch; hard-refresh / wait for CDN.

### 17. API still on legacy DB after pm2 restart

```bash
grep DATABASE_URL /var/www/html/PGDM2026/api/.env.prod
pm2 show induction-api   # cwd must be .../PGDM2026/api
pm2 restart induction-api
```

### 18. Attendance QR / geofence after cutover

Regenerate active sessions so QR payloads use the DISHA course embedding (`DISHA1` + `courseId`).

---

## Command cheat sheet

```bash
cd /var/www/html/PGDM2026
npm run db:stack:up
npm run db:stack:down          # DISHA only — safe for legacy

export NODE_ENV=production DISHA_IMPORT_OK=1
npm run db:import-prod

cd api && npm ci && npx prisma migrate deploy && npm run build
pm2 start ../deploy/ecosystem.config.cjs   # or pm2 restart induction-api
```

---

## Related docs

- [`LEGACY_ROLLBACK.md`](./LEGACY_ROLLBACK.md) — return to `hosting`
- [`DATABASE_BACKUP_RESTORE.md`](./DATABASE_BACKUP_RESTORE.md) — legacy dump restore
- [`LOCAL_DEV.md`](./LOCAL_DEV.md) — local DISHA stack
- [`ecosystem.config.cjs`](./ecosystem.config.cjs) — pm2
- [`nginx/api.pgdm.http2.conf.example`](./nginx/api.pgdm.http2.conf.example)
