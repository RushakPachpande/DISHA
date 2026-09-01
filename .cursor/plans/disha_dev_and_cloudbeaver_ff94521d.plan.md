---
name: DISHA Dev and CloudBeaver
overview: Fix EADDRINUSE on port 3001 with a clear preflight check, keep legacy `npm run dev` untouched on induction DB (5433), add a parallel DISHA script naming convention (`dev:disha`, `prisma:deploy:disha`, etc.), and add CloudBeaver for the DISHA database on port 8979.
todos:
  - id: port-preflight
    content: Add api/scripts/ensure-api-port-free.mjs and predev/predev:disha hooks in api/package.json
    status: completed
  - id: disha-cloudbeaver-compose
    content: Create docker-compose-disha-cloudbeaver.yml and cloudbeaver/disha-entrypoint.sh
    status: completed
  - id: npm-scripts
    content: Add root db:disha:stack:up/down and cloudbeaver scripts; rename API scripts to prisma:deploy:disha pattern
    status: completed
  - id: docs-env
    content: Update api/.env.disha.example CLOUDBEAVER_UPSTREAM to 8979; update DISHA_LOCAL_DEV.md and api/.env.dev.example
    status: completed
isProject: false
---

# DISHA Dev Port Fix + CloudBeaver

## Problem

1. **`EADDRINUSE :3001`** — Only one API process can bind to port 3001. Running `npm run dev` while `npm run dev:disha` (or another Node process) is still active causes the crash you saw.
2. **No DISHA CloudBeaver** — Legacy stack uses [`docker-compose-cloudbeaver.yml`](docker-compose-cloudbeaver.yml) on **8978** → induction DB (5433). DISHA DB (5435) has no DB UI.
3. **Script naming** — You want DISHA commands grouped as `*:disha` (e.g. `prisma:deploy:disha`) while legacy commands stay unchanged.

## Design: two isolated local stacks

```mermaid
flowchart LR
  subgraph legacy [Legacy induction]
    DevEnv[api/.env.dev]
    PG3[Postgres 5433]
    CB8[CloudBeaver 8978]
    API1[npm run dev :3001]
    DevEnv --> PG3
    API1 --> CB8
    CB8 --> PG3
  end

  subgraph disha [DISHA transition]
    DishaEnv[api/.env.disha]
    PG5[Postgres 5435]
    CB9[CloudBeaver 8979]
    API2[npm run dev:disha :3001]
    DishaEnv --> PG5
    API2 --> CB9
    CB9 --> PG5
  end
```

**Rule:** Only **one** API on port **3001** at a time. Legacy and DISHA Docker stacks can run together; the API is switched by command (`dev` vs `dev:disha`).

| | Legacy | DISHA |
|---|---|---|
| API command | `npm run dev` | `npm run dev:disha` |
| Env file | `api/.env.dev` | `api/.env.disha` |
| Postgres | 5433 / `induction` | 5435 / `disha_induction` |
| CloudBeaver host port | 8978 | **8979** (new) |
| CloudBeaver URL | `http://localhost:3001/cloudbeaver/` | same (via active API) |
| `CLOUDBEAVER_UPSTREAM` | `http://127.0.0.1:8978` | `http://127.0.0.1:8979` |

---

## 1. Port preflight (fix EADDRINUSE)

Add [`api/scripts/ensure-api-port-free.mjs`](api/scripts/ensure-api-port-free.mjs):

- Read `PORT` from env (default 3001)
- If port is in use, print the owning PID(s) and a Windows-friendly hint:
  ```powershell
  Get-NetTCPConnection -LocalPort 3001 -State Listen
  Stop-Process -Id <PID> -Force
  ```
- Exit code 1 so nodemon does not loop silently

Wire into [`api/package.json`](api/package.json):

```json
"predev": "node scripts/ensure-api-port-free.mjs",
"predev:disha": "node scripts/ensure-api-port-free.mjs",
"dev": "nodemon",
"dev:disha": "node scripts/with-disha-profile.mjs nodemon"
```

(`predev` / `predev:disha` run automatically before `dev` / `dev:disha`.)

---

## 2. DISHA CloudBeaver (new compose overlay)

### 2.1 New file: [`docker-compose-disha-cloudbeaver.yml`](docker-compose-disha-cloudbeaver.yml)

Mirror [`docker-compose-cloudbeaver.yml`](docker-compose-cloudbeaver.yml) with DISHA-specific values:

- Compose project: `name: disha-induction` (matches [`docker-compose-disha.yml`](docker-compose-disha.yml))
- Container: `disha-induction-cloudbeaver`
- Port: `127.0.0.1:8979:8978`
- Fixed credentials (no `${POSTGRES_*}` — avoids root `.env` pollution, same lesson as DISHA Postgres):
  - `POSTGRES_USER=disha`, `POSTGRES_PASSWORD=disha`, `POSTGRES_DB=disha_induction`
- `CB_SERVER_NAME: DISHA Induction`
- `CB_SERVER_URL: http://localhost:3001/cloudbeaver/`
- Volume: `disha-induction-cloudbeaver-data`
- Entrypoint: new [`cloudbeaver/disha-entrypoint.sh`](cloudbeaver/disha-entrypoint.sh) (connection id `disha-postgres`, display name `DISHA Postgres`, host `db:5432`)

### 2.2 Root npm scripts ([`package.json`](package.json))

```json
"db:disha:up": "docker compose -f docker-compose-disha.yml up -d db",
"db:disha:cloudbeaver:up": "docker compose -f docker-compose-disha.yml -f docker-compose-disha-cloudbeaver.yml up -d cloudbeaver",
"db:disha:stack:up": "docker compose -f docker-compose-disha.yml -f docker-compose-disha-cloudbeaver.yml up -d",
"db:disha:stack:down": "docker compose -f docker-compose-disha.yml -f docker-compose-disha-cloudbeaver.yml down"
```

Keep existing `db:disha:setup` (migrate + seed); document running `db:disha:stack:up` first for DB + CloudBeaver.

---

## 3. Rename DISHA API scripts (`*:disha` convention)

In [`api/package.json`](api/package.json), rename (keep old names as aliases for one release if desired, or replace outright):

| New (preferred) | Current |
|---|---|
| `prisma:deploy:disha` | `prisma:disha:deploy` |
| `prisma:seed:disha` | `prisma:disha:seed` |
| `prisma:generate:disha` | `prisma:disha:generate` |

Update root [`package.json`](package.json) `db:disha:migrate` / `db:disha:seed` to call the new names.

---

## 4. Env template fix

Update [`api/.env.disha.example`](api/.env.disha.example):

```diff
- CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8978
+ CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8979
```

Add a comment that legacy uses 8978. User must re-copy or manually update `api/.env.disha` (agent will not edit real `.env` files).

---

## 5. Documentation updates

Update [`deploy/DISHA_LOCAL_DEV.md`](deploy/DISHA_LOCAL_DEV.md):

- Fix typo (5434 → **5435**)
- **Workflow table**: legacy vs DISHA commands side by side
- CloudBeaver: `npm run db:disha:stack:up` → open `http://localhost:3001/cloudbeaver/` while API runs with `dev:disha`
- Port 3001 conflict: stop the other API first; reference preflight script output

Brief note in [`api/.env.dev.example`](api/.env.dev.example): legacy CloudBeaver stays on 8978; DISHA uses 8979.

---

## 6. What we will NOT change

- [`docker-compose.yml`](docker-compose.yml) and [`docker-compose-cloudbeaver.yml`](docker-compose-cloudbeaver.yml) — legacy untouched
- Production / VPS / real `.env` files
- API CloudBeaver proxy code — already reads `CLOUDBEAVER_UPSTREAM` from env

---

## Verification after implementation

1. Start DISHA stack: `npm run db:disha:stack:up`
2. `cd api && npm run dev:disha` — starts cleanly on 3001
3. Open `http://localhost:3001/cloudbeaver/` — connects to DISHA Postgres
4. Stop DISHA API; `npm run dev` — legacy API starts (induction DB + CB 8978)
5. Run `npm run dev` twice — second run fails fast with PID hint (no nodemon crash loop)
