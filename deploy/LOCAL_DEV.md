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

## Commands

| Command | Action |
|---------|--------|
| `npm run db:up` | Postgres + Redis |
| `npm run db:stack:up` | Postgres + Redis + CloudBeaver |
| `npm run db:stack:down` | Stop DISHA stack (volumes kept) |
| `npm run db:migrate` | `prisma migrate deploy` against `.env.dev` |
| `npm run db:setup` | up → wait → migrate |
| `cd api && npm run dev` | API on 3001 |
| `cd api && npm run prisma:seed:catalog` | Additive IBMR/IPS catalog |

## Rollback to legacy

Switch to the **hosting** branch and use that branch’s `docker-compose.yml` / `npm run db:up` / migrate / seed. Legacy containers and volumes are separate from DISHA.
