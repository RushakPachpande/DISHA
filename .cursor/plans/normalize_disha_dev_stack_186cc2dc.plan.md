---
name: Normalize DISHA Dev Stack
overview: "Make this multi-college branch a normal single-project: plain `npm run dev` + `.env.dev`, DISHA Docker (5435/8979/6380) as the only active stack, remove dual-profile `.env.disha` / `APP_PROFILE` / `:disha` scripts, and leave the legacy induction containers untouched for hosting-branch rollback."
todos:
  - id: load-env
    content: Simplify load-env.ts + nodemon.json (remove .env.disha / APP_PROFILE)
    status: completed
  - id: env-examples
    content: Rewrite api + root .env.*.example for DISHA; delete .env.disha.example files
    status: completed
  - id: compose
    content: Refactor docker-compose-disha*.yml comments/env substitution; comment legacy compose
    status: completed
  - id: npm-scripts
    content: Normalize root + api package.json scripts; add wait-for-db.mjs
    status: completed
  - id: cleanup-docs
    content: Delete dual-profile scripts; soften seed-disha; write LOCAL_DEV.md
    status: completed
  - id: verify
    content: "Verify: db stack + migrate + npm run dev path; CloudBeaver upstream 8979 in examples"
    status: completed
isProject: false
---

# Normalize DISHA branch to a standard project

## Intent

This branch owns the **DISHA** database stack only. Legacy induction (`induction-postgres` / 5433 / 8978 / 6379) stays running for rollback via the **hosting** branch — do not stop, recreate, or point scripts at it.

| | This branch (multi-college) | Hosting branch (legacy) |
|---|---|---|
| Compose used by npm | `docker-compose-disha.yml` (+ cloudbeaver) | `docker-compose.yml` |
| Postgres | `disha-induction-postgres` **5435** | `induction-postgres` **5433** |
| Redis | **6380** | **6379** |
| CloudBeaver | **8979** | **8978** |
| API env | `api/.env.dev` → `.env` | hosting’s `.env.dev` |

```mermaid
flowchart LR
  dev["npm run dev"]
  env["api/.env.dev"]
  api["API :3001"]
  db["disha-induction-postgres :5435"]
  cb["CloudBeaver :8979"]
  legacy["induction-postgres :5433\nuntouched"]
  dev --> env --> api
  api --> db
  api -->|"/cloudbeaver"| cb
  cb --> db
  legacy -.->|"hosting branch only"| legacy
```

## 1. Env loading — back to normal

Rewrite [`api/src/config/load-env.ts`](api/src/config/load-env.ts):

- Remove `.env.disha` preference and `APP_PROFILE` handling
- Dev: `.env.dev` → `.env` → `.env.prod`
- Prod: `.env.prod` → `.env` → `.env.dev`

Update [`api/nodemon.json`](api/nodemon.json): watch `.env`, `.env.dev`, `.env.prod` only (drop `.env.disha`).

Keep [`api/scripts/ensure-api-port-free.mjs`](api/scripts/ensure-api-port-free.mjs) on `predev` only.

## 2. Example env files — DISHA values

**Delete**

- [`api/.env.disha.example`](api/.env.disha.example)
- [`.env.disha.example`](.env.disha.example)

**Rewrite** [`api/.env.dev.example`](api/.env.dev.example) for DISHA local:

- Header: DISHA Induction (multi-college); copy to `api/.env.dev`
- `DATABASE_URL=postgresql://disha:disha@localhost:5435/disha_induction?schema=public`
- `REDIS_URL=redis://127.0.0.1:6380`
- `CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8979`
- Same JWT/CORS/dev knobs as today; remove all `.env.disha` / dual-stack comments

**Rewrite** [`api/.env.prod.example`](api/.env.prod.example) for DISHA naming:

- Comments/project name → DISHA
- Example DB user/db → `disha` / `disha_induction` with `ReplaceWith…` password
- Ports/origins as placeholders appropriate for DISHA deploy (keep structure; do not invent real hosts beyond clear placeholders)

**Rewrite** [`.env.dev.example`](.env.dev.example) / [`.env.prod.example`](.env.prod.example) (repo root) for compose:

- `POSTGRES_USER=disha`, `POSTGRES_PASSWORD=…`, `POSTGRES_DB=disha_induction`
- CloudBeaver admin + `CLOUDBEAVER_SERVER_URL` (dev: `http://localhost:3001/cloudbeaver/`)

User must sync real `api/.env.dev` (and root `.env` if used) from the new examples — agent will not edit real `.env*` files.

## 3. Docker compose — clarify DISHA as this branch’s stack

Refactor (keep filenames):

- [`docker-compose-disha.yml`](docker-compose-disha.yml) — drop “sandbox/experiment” wording; document as **this branch’s** Postgres/Redis; use `${POSTGRES_USER:-disha}` style like legacy so root `.env` can override; keep fixed container names/ports/volumes (`disha-induction-postgres`, **5435**, **6380**, named volumes unchanged so existing data is preserved)
- [`docker-compose-disha-cloudbeaver.yml`](docker-compose-disha-cloudbeaver.yml) — same; use `${POSTGRES_*}` / `${CLOUDBEAVER_*}` from root env; keep **8979**, `disha-entrypoint.sh`, preloaded DISHA connection

Leave [`docker-compose.yml`](docker-compose.yml) + [`docker-compose-cloudbeaver.yml`](docker-compose-cloudbeaver.yml) in the tree for hosting-branch parity, with a short top comment: **not used by npm scripts on this branch; do not `docker compose up` these here** (avoids touching legacy containers).

## 4. package.json scripts — normal names only

**Root [`package.json`](package.json):**

```json
"db:up": "docker compose -f docker-compose-disha.yml up -d db redis",
"db:down": "docker compose -f docker-compose-disha.yml down",
"db:cloudbeaver:up": "docker compose -f docker-compose-disha.yml -f docker-compose-disha-cloudbeaver.yml up -d cloudbeaver",
"db:stack:up": "docker compose -f docker-compose-disha.yml -f docker-compose-disha-cloudbeaver.yml up -d",
"db:stack:down": "docker compose -f docker-compose-disha.yml -f docker-compose-disha-cloudbeaver.yml down",
"db:wait": "node scripts/wait-for-db.mjs",
"db:migrate": "npm run prisma:deploy --prefix api",
"db:setup": "npm run db:up && npm run db:wait && npm run db:migrate"
```

Remove all `db:disha:*`, `db:disha:import-legacy`, `seed:disha:fresh`.

**API [`api/package.json`](api/package.json):**

- Keep: `predev` → `ensure-api-port-free.mjs`, `dev` → nodemon, normal `prisma:*`
- Remove: `predev:disha`, `dev:disha`, all `prisma:*:disha` / `prisma:disha:*`, `backfill:multi-course:disha`, `seed:disha:fresh`
- Add: `"prisma:seed:catalog": "tsx prisma/seed-disha.ts"` (additive IBMR/IPS seed, no profile wrapper)
- Add: `"prisma:backfill-multi-course": "tsx prisma/backfill-multi-course.ts"`

## 5. Delete dual-profile tooling files

- [`api/scripts/with-disha-profile.mjs`](api/scripts/with-disha-profile.mjs)
- [`scripts/clone-legacy-to-disha.mjs`](scripts/clone-legacy-to-disha.mjs)
- [`scripts/wait-for-disha-db.mjs`](scripts/wait-for-disha-db.mjs) → replace with [`scripts/wait-for-db.mjs`](scripts/wait-for-db.mjs) waiting on **5435** / `disha-induction-postgres`
- [`deploy/DISHA_LOCAL_DEV.md`](deploy/DISHA_LOCAL_DEV.md) → replace with a short [`deploy/LOCAL_DEV.md`](deploy/LOCAL_DEV.md): `db:stack:up` → copy env examples → `db:migrate` → `npm run dev` / optional `prisma:seed:catalog`; CloudBeaver at `http://localhost:3001/cloudbeaver/`

## 6. Soften [`api/prisma/seed-disha.ts`](api/prisma/seed-disha.ts)

- Remove `APP_PROFILE` / dual-stack messaging
- Keep a safety check that `DATABASE_URL` looks like `disha_induction` or `:5435` (still refuse legacy 5433)
- Keep additive behavior (never wipe ASM PGDM)

## 7. Docs / CHANGES

- Update any leftover comments in api env examples / README pointers that mention `.env.disha` or `dev:disha`
- Append [`deploy/CHANGES.md`](deploy/CHANGES.md) only if prod example variable *names* or required VPS steps change in a way operators must act on (likely a short note that this branch’s default local/prod DB identity is `disha_induction` / ports above — no secret values)

## Out of scope

- Stopping or migrating legacy Docker volumes/containers
- Changing multi-college product code, QR `DISHA1`, admin UI branding
- Editing real `.env` / `.env.dev` / `.env.disha` on disk (user copies from examples)
- Production VPS cutover execution
