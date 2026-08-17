---
name: Replace With DbGate
overview: Remove Adminer and pgAdmin Compose overlays; add a single DbGate overlay on host port 8081, proxied at `/pg-dbmanage` with `WEB_ROOT` and existing Basic Auth, prewired to Induction Postgres.
todos:
  - id: compose-dbgate
    content: Delete adminer/pgadmin compose files; add docker-compose-dbgate.yml; clean root .env.example
    status: completed
  - id: env-docs
    content: Update api/.env.example and STRIP_PREFIX default; refresh README + VPS_API_DEPLOYMENT
    status: completed
isProject: false
---

# Replace Adminer/pgAdmin with DbGate

## Approach

Keep multi-file Compose: [`docker-compose.yml`](docker-compose.yml) stays Postgres-only. One optional overlay [`docker-compose-dbgate.yml`](docker-compose-dbgate.yml). Keep Express `/pg-dbmanage` + Basic Auth in [`api/src/modules/db-manage/proxy.ts`](api/src/modules/db-manage/proxy.ts).

```mermaid
flowchart LR
  Browser["Browser :3001/pg-dbmanage"] -->|Basic Auth| API["induction-api"]
  API -->|proxy preserve path| DbGate["dbgate :8081"]
  DbGate --> DB["db:5432"]
```

| Piece | Value |
|-------|--------|
| Image | `dbgate/dbgate` pinned stable tag (prefer alpine) at implement time |
| Host bind | `127.0.0.1:8081:3000` (reuse 8081; Adminer gone) |
| Subpath | `WEB_ROOT=/pg-dbmanage` ([DbGate env docs](https://docs.dbgate.io/env-variables/index.html)) |
| API env | `DB_MANAGE_UPSTREAM=http://127.0.0.1:8081`, `DB_MANAGE_STRIP_PREFIX=false` |
| DB link | Preconfigured connection `SERVER=db`, `PORT=5432`, credentials from root `POSTGRES_*` |

## 1. Remove Adminer / pgAdmin

- Delete [`docker-compose-adminer.yml`](docker-compose-adminer.yml)
- Delete [`docker-compose-pgadmin.yml`](docker-compose-pgadmin.yml)
- Strip `PGADMIN_*` from [`.env.example`](.env.example)

## 2. Add [`docker-compose-dbgate.yml`](docker-compose-dbgate.yml)

Header comments with apply/stop commands (same style as current overlays).

Service sketch:

```yaml
services:
  dbgate:
    image: dbgate/dbgate:<pinned>
    container_name: induction-dbgate
    depends_on:
      db:
        condition: service_healthy
    ports:
      - "127.0.0.1:8081:3000"
    environment:
      WEB_ROOT: /pg-dbmanage
      CONNECTIONS: induction
      LABEL_induction: Induction Postgres
      SERVER_induction: db
      PORT_induction: 5432
      USER_induction: ${POSTGRES_USER:-induction}
      PASSWORD_induction: ${POSTGRES_PASSWORD:-induction}
      DATABASE_induction: ${POSTGRES_DB:-induction}
      ENGINE_induction: postgres@dbgate-plugin-postgres
    volumes:
      - induction_dbgate_data:/root/.dbgate
```

Official refs: [dbgate/dbgate Docker Hub](https://hub.docker.com/r/dbgate/dbgate), [env variables](https://docs.dbgate.io/env-variables/index.html).

No DbGate `LOGINS` required — API Basic Auth remains the gate (same as before).

## 3. API env / docs only (proxy code stays)

- [`api/.env.example`](api/.env.example): single DbGate block (`UPSTREAM=8081`, `STRIP_PREFIX=false`); drop Adminer/pgAdmin comments.
- Default `DB_MANAGE_STRIP_PREFIX` in [`api/src/config/env.ts`](api/src/config/env.ts) → **false** (matches DbGate `WEB_ROOT`).
- Update [`README.md`](README.md), [`VPS_API_DEPLOYMENT.md`](VPS_API_DEPLOYMENT.md): DbGate-only instructions; remove Adminer/pgAdmin.

## Operator note (docs)

After switching, stop/remove old containers if still running:

```bash
docker rm -f induction-adminer induction-pgadmin
docker compose -f docker-compose.yml -f docker-compose-dbgate.yml up -d
```

Open `http://localhost:3001/pg-dbmanage` with Basic Auth.
