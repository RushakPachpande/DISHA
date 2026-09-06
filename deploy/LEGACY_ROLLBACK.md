# Legacy rollback (`hosting`)

Operator guide to restore the **legacy** Induction stack after a DISHA production cutover — without harming the DISHA database copy (so you can re-cutover later).

- **Branch:** `hosting`
- **DISHA deploy guide:** [`DISHA_PRODUCTION_DEPLOY.md`](./DISHA_PRODUCTION_DEPLOY.md)
- **DISHA checkout (typical):** `/var/www/html/PGDM2026`
- **Legacy checkout:** often a separate tree still used for the pre-DISHA release (e.g. `/var/www/html/PGDM`). If legacy and DISHA share one directory, you must `git checkout hosting` carefully and repoint env — prefer separate directories when possible.

Rollback does **not** require restoring a SQL dump if legacy Postgres was left running and untouched during cutover.

---

## When to use this

- DISHA go-live failed smoke tests or blocked users
- Stakeholders request immediate return to the previous PGDM experience
- Domains must stay the same (API + Azure SWA)

---

## What stays untouched

| Asset | Rollback behavior |
|-------|-------------------|
| Legacy Postgres / Redis containers | Keep running; do not drop volumes |
| Legacy production data | Already intact if cutover only **read** legacy |
| DISHA Postgres (5435) / Redis (6380) / CloudBeaver (8979) | May stay up or be stopped — **optional**; do not `docker volume rm` unless intentional |
| Safety dumps under `~/pg_backups/` | Keep |

---

## Strategy (short downtime)

1. Point production API process at **legacy** DB/Redis and **`hosting`** code.
2. Rebuild API; restart pm2.
3. Dispatch **legacy** Azure SWA workflows (pinned to `hosting`).
4. Confirm nginx still proxies `api.*` → `127.0.0.1:3001`.
5. Smoke-test; leave DISHA stack available for a later re-deploy.

---

## Prerequisites

- [ ] SSH on VPS
- [ ] Know legacy app path and that `induction-postgres` is healthy
- [ ] Know which pm2 app name serves Induction API (`induction-api` in [`ecosystem.config.cjs`](./ecosystem.config.cjs) for DISHA)
- [ ] GitHub Actions access for legacy SWA workflows

```bash
docker ps --filter name=induction-postgres
docker exec induction-postgres pg_isready -U induction -d induction
pm2 status
```

---

## Step-by-step

### 1. Confirm legacy database is alive

```bash
docker exec induction-postgres psql -U induction -d induction -t -A -c "SELECT count(*) FROM students;"
```

If this fails or returns empty unexpectedly, restore from `~/pg_backups/...` first ([`DATABASE_BACKUP_RESTORE.md`](./DATABASE_BACKUP_RESTORE.md)) before flipping fronts.

### 2. Check out `hosting` on the legacy app path

**If legacy lives in a separate directory** (recommended):

```bash
cd /var/www/html/PGDM          # ← adjust to your legacy path
git fetch origin
git checkout hosting
git pull origin hosting
git status
```

**If you only have `/var/www/html/PGDM2026`:**

```bash
cd /var/www/html/PGDM2026
# Optional: tag/note current disha tip before switching
git fetch origin
git checkout hosting
git pull origin hosting
```

Switching a shared directory away from `disha` removes DISHA-only files from the working tree until you check out `disha` again. Prefer a second clone for DISHA when possible.

### 3. Point API env at legacy

Edit the API env used by the legacy process (often `api/.env` or `api/.env.prod` on the **hosting** tree):

- `DATABASE_URL` → legacy Postgres (e.g. `127.0.0.1:5433`, db/user `induction`)
- `REDIS_URL` → legacy Redis (e.g. `127.0.0.1:6379`)
- CORS / app URLs unchanged (same SWA domains)
- `HOST=127.0.0.1`, `PORT=3001`

Do **not** leave `DATABASE_URL` on `:5435` / `disha_induction` while serving hosting code.

### 4. Install, generate, migrate, build (hosting)

```bash
cd /path/to/legacy/api    # hosting checkout
npm ci
export NODE_ENV=production
npx prisma generate
npx prisma migrate deploy
npx prisma migrate status
npm run build
```

If migrate status shows unexpected pending migrations, stop and confirm you are on **`hosting`** and pointing at the **legacy** database — do not apply DISHA migrations to legacy.

### 5. Restart API with pm2

Align pm2 `cwd` with the **hosting** API directory.

If DISHA used [`ecosystem.config.cjs`](./ecosystem.config.cjs) with `cwd: /var/www/html/PGDM2026/api`:

```bash
pm2 stop induction-api
# Start from hosting tree — either update ecosystem cwd to the legacy api path, or:
cd /path/to/legacy/api
pm2 start dist/index.js --name induction-api --update-env
# Or: pm2 delete induction-api && pm2 start /path/to/legacy/deploy/ecosystem.config.cjs

pm2 save
pm2 status
curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3001/ || true
```

Confirm `pm2 show induction-api` shows the hosting `cwd` and that logs do not reference DISHA migrate errors.

### 6. Nginx

Usually **no domain change**. Confirm upstream is still `127.0.0.1:3001` and reload if you edited configs:

```bash
sudo nginx -t
sudo systemctl reload nginx
```

### 7. Flip frontends to hosting builds

Dispatch the **legacy** workflows (pinned to branch `hosting`):

- **Deploy Admin Portal to Azure SWA** → `.github/workflows/azure-swa-admin.yml`
- **Deploy Student Portal to Azure SWA** → `.github/workflows/azure-swa-student.yml`

Do **not** run `azure-swa-*-disha.yml` for rollback.

Same Azure SWA tokens and domains as DISHA — only the built artifacts change.

### 8. Smoke test

1. Student and admin portals load on production URLs
2. Login with a known **legacy** student and admin
3. Attendance / quiz / reports match pre-cutover expectations
4. Confirm API is **not** reading DISHA:

```bash
# On VPS — from the process env or api env file
grep DATABASE_URL /path/to/legacy/api/.env*
# Expect legacy host/port/db, not :5435 / disha_induction
```

### 9. Optional: pause DISHA stack (keep volumes)

```bash
cd /var/www/html/PGDM2026
git checkout disha    # if you switched the tree away; or use a second clone
npm run db:stack:down
# Volumes retained — do NOT docker volume rm unless intentional
```

Leaving DISHA containers running is fine; they just consume ports 5435/6380/8979.

---

## Re-cutover to DISHA later

1. Follow [`DISHA_PRODUCTION_DEPLOY.md`](./DISHA_PRODUCTION_DEPLOY.md) again from the `disha` tree.
2. Re-run import only if DISHA data is stale vs legacy (import wipes **DISHA** data only).
3. Dispatch `*-disha` SWA workflows.

---

## Edge cases and fixes

### 1. SWA still shows DISHA UI

You dispatched `*-disha` workflows by mistake. Re-run **hosting**-pinned workflows (`azure-swa-admin.yml` / `azure-swa-student.yml`). Hard-refresh / wait for CDN.

### 2. API still on DISHA (`:5435`)

```bash
pm2 show induction-api
grep DATABASE_URL /path/to/api/.env*
# Fix env, restart pm2 with --update-env
pm2 restart induction-api --update-env
```

### 3. Wrong pm2 cwd (still PGDM2026 after intending hosting)

Delete/recreate the pm2 process with the correct `cwd`, or start `dist/index.js` from the hosting `api/` directory. `pm2 save` afterward.

### 4. Prisma migrate fails / schema mismatch

Hosting code + DISHA database (or the reverse) causes migrate/runtime errors. Always pair:

| Code branch | Database |
|-------------|----------|
| `hosting` | Legacy (`induction`, typically :5433) |
| `disha` | DISHA (`disha_induction`, :5435) |

### 5. Legacy container stopped during DISHA cutover

Start legacy compose from the **hosting** tree. If data was dropped, restore from `~/pg_backups/` — see [`DATABASE_BACKUP_RESTORE.md`](./DATABASE_BACKUP_RESTORE.md).

### 6. Shared directory: lost DISHA working tree

```bash
cd /var/www/html/PGDM2026
git checkout disha
git pull origin disha
```

Env files that are gitignored remain on disk.

### 7. Students/admins cannot log in after rollback

Legacy passwords are whatever was in the legacy DB (unchanged by a correct DISHA import). If DISHA had been used with `--reset-student-passwords`, that only affected DISHA — legacy hashes should still be original.

### 8. Port conflict when restarting DISHA later

If something else took 5435/6380/8979 while DISHA was down, free those ports before `npm run db:stack:up` on the `disha` tree.

### 9. CloudBeaver / nginx `/cloudbeaver/` after rollback

Hosting API may not proxy the DISHA CloudBeaver container. Prefer legacy DB tools or start DISHA CloudBeaver only when operating on DISHA. Do not point production troubleshooting at the wrong database.

### 10. Attendance QR issued on DISHA

Sessions created on DISHA are not in legacy. After rollback, recreate attendance sessions on the legacy admin UI as needed.

---

## Related docs

- [`DISHA_PRODUCTION_DEPLOY.md`](./DISHA_PRODUCTION_DEPLOY.md)
- [`DATABASE_BACKUP_RESTORE.md`](./DATABASE_BACKUP_RESTORE.md)
- [`.github/workflows/azure-swa-admin.yml`](../.github/workflows/azure-swa-admin.yml) / [`azure-swa-student.yml`](../.github/workflows/azure-swa-student.yml) (hosting)
- [`.github/workflows/azure-swa-admin-disha.yml`](../.github/workflows/azure-swa-admin-disha.yml) / [`azure-swa-student-disha.yml`](../.github/workflows/azure-swa-student-disha.yml) (DISHA)
