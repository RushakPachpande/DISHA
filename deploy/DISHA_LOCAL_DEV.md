# DISHA Local Development (separate database)

**Safety:** legacy = rollback / production-safe DB; DISHA = multi-college experiment only. Refresh DISHA from PGDM with `npm run db:disha:import-legacy` (read-only dump from legacy **dev** `induction` → wipe/load `disha_induction`, remap students to ASM → PGDM). Never `docker compose down -v` on the legacy project.

Run the multi-college DISHA stack against a **dedicated Postgres** without touching the original induction database (`docker-compose.yml` on port **5433**).

| Stack | Compose | Host port | Database | CloudBeaver |
|-------|---------|-----------|----------|-------------|
| PGDM induction (legacy) | `docker-compose.yml` | 5433 | `induction` | 8978 |
| DISHA multi-college sandbox | `docker-compose-disha.yml` | **5435** | `disha_induction` | **8979** |

Only **one API** can use port **3001** at a time. Both Docker stacks may run together.

## Env file preference (transition)

Until cutover, [`api/src/config/load-env.ts`](../api/src/config/load-env.ts) behaves as follows when `NODE_ENV` is not `production`:

1. If `api/.env.disha` **exists** → load **only** that file (DISHA DB **5435** / CloudBeaver **8979**).
2. Otherwise → `.env.dev` / `.env` / `.env.prod` as usual (legacy **5433** / **8978**).

So with `.env.disha` present, plain `npm run dev` and `npm run prisma:deploy` hit DISHA — same as `npm run dev:disha`. Production never auto-picks `.env.disha`.

To briefly use the legacy DB **on this branch**, rename or move `api/.env.disha` aside. For ongoing legacy work, use the legacy git branch (its `load-env` does not prefer `.env.disha`; the file can stay on disk).

## Command cheat sheet

| Task | Legacy (induction) | DISHA (transition) |
|------|-------------------|-------------------|
| Start DB | `npm run db:up` | `npm run db:disha:up` |
| Start DB + CloudBeaver | `docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml up -d` | `npm run db:disha:stack:up` |
| Migrate | Rename `.env.disha` aside, then `cd api && npm run prisma:deploy` | `cd api && npm run prisma:deploy:disha` (or plain `prisma:deploy` if `.env.disha` present) |
| Seed | Rename `.env.disha` aside, then `cd api && npm run prisma:wipe:seed` | `npm run db:disha:seed` |
| API | Rename `.env.disha` aside, then `cd api && npm run dev` | `cd api && npm run dev` or `npm run dev:disha` |
| Env file | `api/.env.dev` (and no `.env.disha`, or rename it aside) | `api/.env.disha` |
| CloudBeaver URL | `http://localhost:3001/cloudbeaver/` | same (when API is running with DISHA env) |

## One-time DISHA setup

1. Copy env templates (real files are gitignored):

   ```powershell
   copy api\.env.disha.example api\.env.disha
   ```

2. Start DISHA Postgres + CloudBeaver:

   ```powershell
   npm run db:disha:stack:up
   ```

3. Migrate and seed (wipes DISHA DB only):

   ```powershell
   npm run db:disha:setup
   ```

   Default admin after seed: `admin@disha.local` / `Admin@1234`

## Populate DISHA from legacy dev data

To test DISHA with your **real legacy induction data** (port 5433) instead of the demo seed:

1. Ensure **both** databases are running:

   ```powershell
   npm run db:up
   npm run db:disha:stack:up
   ```

2. Import (read-only on legacy; **replaces** all data in DISHA):

   ```powershell
   npm run db:disha:migrate
   npm run db:disha:import-legacy
   ```

   This wipes DISHA data tables, copies everything from `induction` on port **5433** (legacy **dev** only — never production), then remaps **every student to ASM → PGDM** (IBMR/IIBR → ASM). Quizzes, attendance, reflections, activities, daily scores, and all other row IDs/values stay the same; only college/course assignment changes.

3. Start the DISHA API and log in with your **legacy admin credentials** from `admin_users` (not `admin@disha.local` unless that user exists in legacy data).

4. In the admin program scope bar, select **ASM → PGDM**. Reports, heatmaps, leaderboards, and dashboards should match legacy numbers under that scope.

5. (Optional) Layer the IBMR/IPS multi-college catalog **without wiping** ASM PGDM data:

   ```powershell
   npm run seed:disha:fresh
   ```

   Adds IBMR (MCA, MBA REGULAR, MBA PREMIUM) and IPS (MBA REGULAR, MBA PREMIUM) with Groups 1–10, induction **2026-09-07 → 2026-09-19**, campus geofence presets, and upserts `chairman@asmedu.org` / `webadmin@nextgeninnov8.com`.

| Command | Action |
|---------|--------|
| `npm run db:disha:import-legacy` | Copy legacy 5433 → DISHA 5435 + ASM/PGDM remap |
| `npm run db:disha:import-legacy -- --dry-run` | Print steps without changing data |
| `npm run seed:disha:fresh` | Additive IBMR/IPS catalog seed (keeps ASM PGDM) |

   CloudBeaver admin (first login): `cbadmin` / `DevPassword1Example` — connection **DISHA Postgres** is preconfigured.

## Run apps against DISHA

```powershell
cd api
npm run dev
```

(`npm run dev:disha` is an equivalent explicit alias.)

```powershell
cd student
npm run dev
```

```powershell
cd admin
npm run dev
```

Student and admin use their usual Vite `.env.dev` (API URL via proxy to `http://localhost:3001`). The **API** must load `api/.env.disha` so it connects to port **5435** and CloudBeaver **8979**.

## Admin testing

1. Log in as `admin@disha.local`
2. Select **ASM** → **PGDM** or **MBA** in the program scope bar
3. All lists/reports respect the selected course

## Port 3001 already in use?

If `npm run dev` or `npm run dev:disha` fails with `EADDRINUSE`, stop the other API terminal first. The preflight script prints the process ID:

```powershell
Stop-Process -Id <PID> -Force
```

## Useful commands

| Command | Action |
|---------|--------|
| `npm run db:disha:stack:up` | Start DISHA Postgres + CloudBeaver |
| `npm run db:disha:stack:down` | Stop DISHA stack (data kept) |
| `npm run db:disha:up` | Postgres only |
| `npm run db:disha:cloudbeaver:up` | CloudBeaver only (db must be up) |
| `npm run db:disha:reset` | Wipe volume, migrate + seed fresh |
| `npm run db:disha:import-legacy` | Copy legacy dev DB (5433) into DISHA (5435) + ASM/PGDM remap |
| `npm run seed:disha:fresh` | Additive IBMR/IPS catalog (keeps ASM PGDM) |

## Switch back to legacy induction

Prefer the **legacy git branch** for ongoing legacy work. On this branch only:

```powershell
# Temporarily stop DISHA env preference
Rename-Item api\.env.disha api\.env.disha.off

npm run db:up
cd api
npm run dev
```

Legacy CloudBeaver: `docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml up -d` (port **8978**). Rename `api\.env.disha.off` back to `.env.disha` when returning to DISHA.
