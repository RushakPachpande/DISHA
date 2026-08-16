---
name: DB Manage UI Compose
overview: Add optional Adminer and pgAdmin via multi-file Docker Compose overlays, and expose whichever is running at `http://localhost:3000/pg-dbmanage` (or :3001) through an Express reverse proxy gated by HTTP Basic Auth.
todos:
  - id: compose-overlays
    content: Add docker-compose-adminer.yml and docker-compose-pgadmin.yml with apply/stop comments; extend root .env.example
    status: completed
  - id: api-proxy-auth
    content: Add env vars, Basic Auth + http-proxy-middleware at /pg-dbmanage in api; wire app.ts
    status: completed
  - id: docs
    content: Document overlay usage in README and brief production note in VPS_API_DEPLOYMENT.md
    status: completed
isProject: false
---

# DB manager UI at `/pg-dbmanage`

## Approach

```mermaid
flowchart LR
  Browser["Browser\nlocalhost:3000/pg-dbmanage"] -->|Basic Auth| API["induction-api"]
  API -->|proxy| UI["Adminer :8080\nor pgAdmin :5050"]
  UI --> DB["induction-postgres\ndb:5432"]
```

- Keep [`docker-compose.yml`](docker-compose.yml) as Postgres-only (unchanged role).
- Add overlay files the operator merges manually (never both UIs at once):
  - [`docker-compose-adminer.yml`](docker-compose-adminer.yml)
  - [`docker-compose-pgadmin.yml`](docker-compose-pgadmin.yml)
- API mounts **`/pg-dbmanage`** only when enabled and a Basic Auth password is configured; otherwise the path is absent (404).
- UI containers bind **`127.0.0.1` only** so they are not public; traffic arrives via the API (or SSH tunnel to the API host).

## 1. Compose overlays

### [`docker-compose-adminer.yml`](docker-compose-adminer.yml)

- Service `adminer`, image `adminer:4` (pinned stable tag, not `latest`).
- `ports: ["127.0.0.1:8080:8080"]`
- `environment.ADMINER_DEFAULT_SERVER: db` (Docker DNS name of the primary compose `db` service)
- `depends_on: db` with healthy condition
- Top-of-file comments with exact commands:

```bash
# Start Postgres + Adminer:
#   docker compose -f docker-compose.yml -f docker-compose-adminer.yml up -d
# Stop UI only (keep db):
#   docker compose -f docker-compose.yml -f docker-compose-adminer.yml stop adminer
# Tear down UI service:
#   docker compose -f docker-compose.yml -f docker-compose-adminer.yml rm -sf adminer
#
# Then set api/.env (see comments) and open:
#   http://localhost:3000/pg-dbmanage
# Server: db   User/Password/DB: from root .env POSTGRES_*
```

### [`docker-compose-pgadmin.yml`](docker-compose-pgadmin.yml)

- Service `pgadmin`, image `dpage/pgadmin4` with a pinned version tag.
- `ports: ["127.0.0.1:5050:80"]`
- Env: `PGADMIN_DEFAULT_EMAIL`, `PGADMIN_DEFAULT_PASSWORD` from root `.env` (new keys with placeholders); `SCRIPT_NAME=/pg-dbmanage` so assets work under the API path ([pgAdmin container docs](https://www.pgadmin.org/docs/pgadmin4/latest/container_deployment.html)).
- Same style of apply/stop comments; note host for server registration inside pgAdmin is `db`, port `5432`.

### Root [`.env.example`](.env.example)

Add documented keys (no secrets):

```env
# Optional UI overlays (pick one compose file)
# PGADMIN_DEFAULT_EMAIL=admin@example.com
# PGADMIN_DEFAULT_PASSWORD=change-me
```

## 2. API: Basic Auth + reverse proxy

### Env ([`api/.env.example`](api/.env.example) + [`api/src/config/env.ts`](api/src/config/env.ts))

| Var | Role |
|-----|------|
| `DB_MANAGE_ENABLED` | `true` to mount the route |
| `DB_MANAGE_UPSTREAM` | `http://127.0.0.1:8080` (Adminer) or `http://127.0.0.1:5050` (pgAdmin) |
| `DB_MANAGE_STRIP_PREFIX` | `true` for Adminer (rewrite `/pg-dbmanage` → `/`); `false` for pgAdmin (`SCRIPT_NAME`) |
| `DB_MANAGE_BASIC_USER` | Basic Auth username (default `dbadmin`) |
| `DB_MANAGE_BASIC_PASSWORD` | Required when enabled; min 12 chars — route refuses to mount if missing/weak |

Fail closed: if `DB_MANAGE_ENABLED=true` but password invalid/missing, log a clear warning and **do not** register `/pg-dbmanage`.

### Implementation

- Add stable dependency `http-proxy-middleware` in [`api/`](api/) (latest stable; run `npm audit` after install).
- New module e.g. [`api/src/modules/db-manage/proxy.ts`](api/src/modules/db-manage/proxy.ts):
  - HTTP Basic Auth middleware (timing-safe compare via `crypto.timingSafeEqual`)
  - Tight rate limit on `/pg-dbmanage`
  - `createProxyMiddleware` with `changeOrigin`, `ws: true`, path rewrite controlled by `DB_MANAGE_STRIP_PREFIX`
- Wire in [`api/src/app.ts`](api/src/app.ts) **before** the JSON body parser for that path (or use a router mounted early) so large UI POSTs are not eaten by `express.json`; skip/adjust Helmet CSP for this path so Adminer/pgAdmin HTML/assets load.
- Keep `/health` unchanged.

Suggested `api/.env` snippets (also duplicated as comments in each compose overlay):

```env
# Adminer:
DB_MANAGE_ENABLED=true
DB_MANAGE_UPSTREAM=http://127.0.0.1:8080
DB_MANAGE_STRIP_PREFIX=true
DB_MANAGE_BASIC_USER=dbadmin
DB_MANAGE_BASIC_PASSWORD=replace-with-long-secret

# pgAdmin (instead of Adminer):
# DB_MANAGE_UPSTREAM=http://127.0.0.1:5050
# DB_MANAGE_STRIP_PREFIX=false
```

## 3. Docs touch

- Short subsection in [`README.md`](README.md) under local run: how to start Adminer vs pgAdmin overlays and open `/pg-dbmanage`.
- One paragraph in [`VPS_API_DEPLOYMENT.md`](VPS_API_DEPLOYMENT.md): bind is localhost-only; enable only with a strong Basic password; prefer not leaving the overlay running 24/7 on production.

## Out of scope

- Changing Postgres host port (LevelUP `5432` conflict) — unchanged.
- Running Adminer and pgAdmin simultaneously.
- Public Nginx location for `/pg-dbmanage` without Basic Auth (API gate is the control).
