# DISHA Induction — local development

This branch uses the **DISHA** Docker stack only. Legacy induction (`induction-postgres` on **5433**) stays on the **hosting** branch for rollback — do not start or tear it down from here.

| Service | Host port |
|---------|-----------|
| Postgres (`disha-induction-postgres`) | **5435** |
| Redis | **6380** |
| CloudBeaver | **8979** (via API proxy) |
| API | **3001** |

## One-time setup

1. Copy env templates:

   ```powershell
   copy api\.env.dev.example api\.env.dev
   copy .env.dev.example .env
   ```

2. Start Postgres + Redis + CloudBeaver:

   ```powershell
   npm run db:stack:up
   ```

3. Migrate:

   ```powershell
   npm run db:migrate
   ```

   Or all-in-one: `npm run db:setup` (db + wait + migrate; no wipe seed).

4. Optional — layer IBMR/IPS catalog without wiping ASM PGDM data:

   ```powershell
   cd api
   npm run prisma:seed:catalog
   ```

There is **no** `npm run` wipe/reset seed on this branch. The old destructive wipe lives at [`api/prisma/archive/`](../api/prisma/archive/README.md) and must be invoked manually with `npx tsx` only if you intentionally empty a disposable DB.
## Day-to-day

```powershell
npm run db:stack:up          # if containers are not running
cd api
npm run dev                  # loads api/.env.dev → DISHA DB on 5435
```

Student / admin: usual Vite apps against `http://localhost:3001`.

CloudBeaver (with API running): [http://localhost:3001/cloudbeaver/](http://localhost:3001/cloudbeaver/)  
First login: `cbadmin` / value from root `.env` (`CLOUDBEAVER_ADMIN_PASSWORD`, default in `.env.dev.example`).

## Import a prod dump

Load a legacy/prod `pg_dump` into local DISHA for realistic testing. Restores into local **induction-postgres (5433)** first, then copies data into DISHA (**5435**), **clones PGDM content onto each college** (IBMR + IIBR), resets **student** passwords to `Test@1234`, and ensures `superadmin@disha.internal` (`SuperAdmin@123`). Legacy admin/mentor/chairman passwords and roles are unchanged.

**Prerequisites:** both Docker stacks running and healthy (`induction-postgres` on 5433 + `disha-induction-postgres` on 5435). No docker-compose changes.

```powershell
# Preview steps only
npm run db:import-prod -- --sql=".\legacy-db.sql" --dry-run

# Full import (wipes local 5433 clone + DISHA data — never production)
npm run db:import-prod -- --sql=".\legacy-db.sql"
# or: npm run db:import-prod -- --sql="D:\path\induction_YYYYMMDD.sql"
```

Optional flags:

- `--skip-restore` — reuse already-loaded local legacy staging
- `--skip-catalog` — skip additive IBMR/IPS MBA/MCA seed
- `--force-asm` — emergency sandbox: remap everyone to ASM → PGDM (not the default cutover path)

**After import**

- Students: `Test@1234`
- Admins / mentors / chairman: **legacy passwords and roles**
- `superadmin@disha.internal`: `SuperAdmin@123` (`super_admin`)
- Admin UI scope: **PGDM → IBMR** and/or **IIBR** (course-first filter)
- Optional DEV only: `cd api && npm run prisma:seed:dummy`

## Commands

| Command | Action |
|---------|--------|
| `npm run db:up` | Postgres + Redis |
| `npm run db:stack:up` | Postgres + Redis + CloudBeaver |
| `npm run db:stack:down` | Stop DISHA stack (volumes kept) |
| `npm run db:migrate` | `prisma migrate deploy` against `.env.dev` |
| `npm run db:setup` | up → wait → migrate |
| `npm run db:import-prod -- --sql=<path>` | Restore dump → DISHA + dual-college PGDM + student password reset |
| `cd api && npm run dev` | API on 3001 |
| `cd api && npm run prisma:seed:catalog` | Additive IBMR/IPS catalog |
| `cd api && npm run prisma:seed:dummy` | DEV-only dummy MBA/MCA data |

## Rollback to legacy

Switch to the **hosting** branch and use that branch’s `docker-compose.yml` / `npm run db:up` / migrate / seed. Legacy containers and volumes are separate from DISHA.
