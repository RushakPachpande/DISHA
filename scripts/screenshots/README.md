# Automated LinkedIn Screenshots

Capture all PGDM Induction roles into numbered PNG folders. Uses a **separate Docker Postgres on port 5434** so your normal local DB on **5433** stays untouched.

## Recommended workflow (keep main DB clean)

### 1. One-time Chromium install

```bash
npm run screenshots:install
```

### 2. Build / refresh the anonymized SQL dump

Keep the real dump outside the repo, then:

```bash
node scripts/anonymize-dummy-sql.mjs \
  --in C:\Users\DIVINE\pg_backups\induction_real.sql \
  --out C:\Users\DIVINE\pg_backups\induction_dummy.sql
```

See [anonymize-dummy-sql.README.md](../anonymize-dummy-sql.README.md).

### 3. Start the screenshots database and load the dump

```bash
npm run db:screenshots:up
npm run db:screenshots:load -- --sql C:\Users\DIVINE\pg_backups\induction_dummy.sql
# load also applies pending Prisma migrations on 5434 (e.g. daily performance tables)
```

| | Main local DB | Screenshots DB |
| --- | --- | --- |
| Compose | `docker-compose.yml` | `docker-compose.screenshots.yml` |
| Container | `induction-postgres` | `induction-postgres-screenshots` |
| Host port | **5433** | **5434** |
| Volume | `induction-postgres-data` | `induction-postgres-screenshots-data` |

### 4. Point the API at 5434 (without editing `.env.dev`)

Stop your normal API on port **3001**, then:

```bash
npm run api:screenshots
```

That starts `api/` with `DATABASE_URL` overridden to `127.0.0.1:5434`. Your `api/.env.dev` is not modified.

Keep student (**https://localhost:5173**, mkcert) and admin (**http://localhost:5174**) running as usual.

### 5. Capture

```bash
npm run screenshots -- --out "D:/LinkedIn/induction-shots" --date-range 2026-08-19,2026-08-25
```

### 6. Switch back to normal dev

1. Stop `api:screenshots` (Ctrl+C).
2. Start your normal API again (`cd api && npm run dev`) — it still uses **5433** from `.env.dev`.
3. Optionally stop the screenshots DB: `npm run db:screenshots:down` (volume keeps data until you remove it).

```bash
# Optional: wipe screenshots volume entirely
docker compose -f docker-compose.screenshots.yml down -v
```

## Default login credentials (dummy dump)

| Role | Email | Password |
| --- | --- | --- |
| Student | `student1@example.local` | `Test@1234` |
| Mentor | `mentor1@example.local` | `Admin@1234` |
| Admin | `admin1@example.local` | `Admin@1234` |
| Chairman | `chairman@example.local` | `Admin@1234` |

## Capture output layout

```text
<out>/
  student/   01-login … 10-profile
  mentor/    01-login … 06-mentor-profile
  admin/     01-login … 25-profile
  chairman/  01-login … 11-profile
```

## Commands reference

### Database

| Script | Purpose |
| --- | --- |
| `npm run db:screenshots:up` | Start screenshots Postgres on **5434** |
| `npm run db:screenshots:down` | Stop screenshots Postgres (keeps volume) |
| `npm run db:screenshots:load -- --sql <path>` | Recreate DB inside screenshots container and load SQL |
| `npm run api:screenshots` | Run API against **5434** (stop normal API first) |

### Capture

```bash
npm run screenshots -- --out <dir> [options]
```

| Flag | Default | Meaning |
| --- | --- | --- |
| `--out` | required | Output folder |
| `--apps` | `student,mentor,admin,chairman` | Which roles to capture |
| `--date-range` | (page default) | `today` \| `yesterday` \| `YYYY-MM-DD` \| `YYYY-MM-DD,YYYY-MM-DD` |
| `--student-url` | `https://localhost:5173` | Student + mentor app |
| `--admin-url` | `http://localhost:5174` | Admin + chairman app |
| `--full-page` | `true` | Full scroll height (`--no-full-page` for viewport only) |
| `--headed` | `false` | Show the browser (debug) |
| `--student-email` / `--student-password` | dummy defaults | Student login |
| `--mentor-email` / `--mentor-password` | dummy defaults | Mentor login |
| `--admin-email` / `--admin-password` | dummy defaults | Admin login |
| `--chairman-email` / `--chairman-password` | dummy defaults | Chairman login |

Examples:

```bash
# All roles, custom date range for dashboard + reports
npm run screenshots -- --out "D:/LinkedIn/induction-shots" --date-range 2026-08-19,2026-08-25

# Only admin + chairman
npm run screenshots -- --out ./shots --apps admin,chairman --date-range 2026-08-19,2026-08-25

# Only student, headed debug
npm run screenshots -- --out ./shots --apps student --headed
```

## How capture works

1. **Guest pages** (login / register): clean browser context, no cookies.
2. **Authenticated pages**: one browser context per role → UI login with credentials → visit each route in order.
3. **Date filter**: for dashboard and report tabs, opens Filter Timeline and applies `--date-range`.
4. **Bottom nav**: on full-page mobile shots, the fixed bottom nav is moved to the bottom of the image so it stays visible (not floating mid-page).

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Login fails / every shot is login | API not on screenshots DB, or dump not loaded. Use `npm run api:screenshots` after `db:screenshots:load`. |
| `ERR_EMPTY_RESPONSE` / student & mentor all fail | Student Vite is **HTTPS** (`vite-plugin-mkcert`). Capture uses `https://localhost:5173`. Do not use `http://`. Also restart Vite if it is wedged. |
| API connects to wrong data | You still have the normal API on 3001. Stop it, then run `api:screenshots`. |
| Port 5434 in use | `docker ps` and stop whatever is bound to 5434. |
| Date filter errors | Pass `--date-range` inside the induction window after a successful login. |
| Mentor/chairman empty | Use anonymized dump users (`mentor1@…`, `chairman@…`). |
| Group matrix detail blank / warning | Dump may predate `group_daily_performances`. `db:screenshots:load` now runs `prisma migrate deploy` on **5434**. Re-load or run migrate, then re-capture. |
