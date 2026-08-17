---
name: Conflict Free Ports
overview: "Retarget PGDM Induction host ports so it can run beside LevelUP without clashing: Postgres 5433, API 3001, Adminer 8081, pgAdmin 5051 — updating Compose, defaults, Vite proxies, DB-manage docs, and deploy/runbooks."
todos:
  - id: compose-ports
    content: Remap host ports in docker-compose.yml (5433), adminer (8081), pgadmin (5051) + header comments
    status: completed
  - id: api-vite-defaults
    content: Update api PORT/DATABASE_URL defaults and examples; Vite proxies to 3001
    status: completed
  - id: docs-rules
    content: Update README, VPS_API_DEPLOYMENT, deploy README, close-terminals rule for coexistence ports
    status: completed
isProject: false
---

# Conflict-free ports beside LevelUP

## Port map (chosen)

| Service | LevelUP (unchanged) | This app (new) |
|---------|---------------------|----------------|
| Postgres (host) | `127.0.0.1:5432` | `127.0.0.1:5433` → container `:5432` |
| API | `:3000` | `:3001` |
| Adminer UI | — | `127.0.0.1:8081` |
| pgAdmin UI | — | `127.0.0.1:5051` |
| Student / Admin Vite | (their own) | `:5173` / `:5174` (unchanged; local SPA only) |

Inside Docker, Postgres remains port **5432**; Adminer/pgAdmin still use hostname `db` and port `5432`. Only **host-published** ports change.

```mermaid
flowchart TB
  subgraph host [Same_VPS_or_dev_machine]
    LDb["LevelUP Postgres :5432"]
    PDb["Induction Postgres :5433"]
    LApi["levelup-api :3000"]
    PApi["induction-api :3001"]
    Adm["Adminer :8081"]
    Pga["pgAdmin :5051"]
  end
  PApi -->|"/pg-dbmanage"| Adm
  PApi -->|"/pg-dbmanage"| Pga
  Adm --> PDb
  Pga --> PDb
```

## 1. Docker Compose

- [`docker-compose.yml`](docker-compose.yml): `"127.0.0.1:5433:5432"`; short comment that LevelUP owns host `5432`.
- [`docker-compose-adminer.yml`](docker-compose-adminer.yml): `"127.0.0.1:8081:8080"`; update header comments (`DB_MANAGE_UPSTREAM=http://127.0.0.1:8081`, API URL `:3001`).
- [`docker-compose-pgadmin.yml`](docker-compose-pgadmin.yml): `"127.0.0.1:5051:80"`; same comment updates (`5051`, API `:3001`). Host registration inside pgAdmin stays **Host `db` / Port `5432`**.

## 2. API defaults and examples

- [`api/.env.example`](api/.env.example):
  - `DATABASE_URL=...@localhost:5433/...`
  - `PORT=3001`
  - DB manage upstreams `8081` / `5051`
  - Production block already uses `3001`; align comments so local and VPS both use **3001**.
- [`api/src/config/env.ts`](api/src/config/env.ts): default `PORT` **3001** (was 3000).

No Prisma schema change (DB name/role unchanged).

## 3. Vite proxies (local)

- [`student/vite.config.ts`](student/vite.config.ts) and [`admin/vite.config.ts`](admin/vite.config.ts): proxy `/api` and `/uploads` → `http://127.0.0.1:3001`.
- [`student/.env.example`](student/.env.example) / [`admin/.env.example`](admin/.env.example): warn against `localhost:3000` → mention **3001**.

## 4. Docs and deploy consistency

- [`README.md`](README.md): apps table API URL `:3001`; Compose/DB-manage section uses `5433` / `8081` / `5051` / `3001`; remove “do not run LevelUP on 5432 at the same time” (coexistence is the goal); firewall note includes **3001** and **5433**.
- [`VPS_API_DEPLOYMENT.md`](VPS_API_DEPLOYMENT.md): `DATABASE_URL` host port **5433**; optional DB UI note uses `8081`/`5051`; keep Nginx → `3001`.
- [`deploy/README.md`](deploy/README.md): confirm Postgres host port **5433** in env examples if mentioned.
- [`.cursor/rules/close-terminals-after-work.mdc`](.cursor/rules/close-terminals-after-work.mdc): free **3001** (and keep 5173/5174); treat **3000** as LevelUP — do not kill LevelUP’s listener unless this agent started it.

## Out of scope

- Changing LevelUP ports or configs.
- Renaming Docker volume/container (already `induction-*`, unique).
- Moving Vite off 5173/5174 unless LevelUP later collides on the same machine (not reported).
