---
name: CloudBeaver DB UI
overview: Replace DbGate with CloudBeaver as the production-capable database UI at `/cloudbeaver`, gated by API Basic Auth from `api/.env`, with a second CloudBeaver admin login inside the app. Remove all DbGate/pgAdmin/Adminer artifacts and wire Docker + nginx for the VPS.
todos:
  - id: remove-dbgate
    content: Delete docker-compose-dbgate.yml and all DbGate references from docs/env
    status: completed
  - id: compose-cloudbeaver
    content: Add docker-compose-cloudbeaver.yml overlay + data-sources.json preconfig for db:5432
    status: completed
  - id: api-proxy
    content: Rename db-manage module to cloudbeaver; rewrite proxy for /cloudbeaver path with CLOUDBEAVER_* env + WS auth
    status: completed
  - id: env-docs
    content: Update api/.env.example, .env.example, README.md, VPS_API_DEPLOYMENT.md with CloudBeaver prod/local instructions
    status: completed
  - id: nginx-docs
    content: Document nginx /cloudbeaver/ WebSocket location block for VPS manual apply
    status: completed
isProject: false
---

# Replace DbGate with CloudBeaver at `/cloudbeaver`

## Goal

Remove DbGate entirely and expose **CloudBeaver** at:

`https://api.pgdminduction.nextgeninnov8.com/cloudbeaver/`

**Auth model (per your choice): two layers**
1. **API Basic Auth** (from `api/.env`) — fail-closed; without valid credentials the route is never mounted / returns 401
2. **CloudBeaver admin login** — separate credentials configured in Docker (not anonymous access)

```mermaid
sequenceDiagram
  participant Browser
  participant Nginx
  participant API as Induction_API
  participant CB as CloudBeaver_8978
  participant PG as Postgres_db_5432

  Browser->>Nginx: GET /cloudbeaver/
  Nginx->>API: proxy :3001
  API->>API: Basic Auth check CLOUDBEAVER_BASIC_*
  alt invalid or disabled
    API-->>Browser: 401 or 404
  else valid Basic Auth
    API->>CB: proxy /cloudbeaver/*
    CB-->>Browser: CloudBeaver login UI
    Browser->>CB: CloudBeaver admin credentials
    CB->>PG: query via preconfigured connection
  end
```

## Current state

- **DbGate** is integrated via [`docker-compose-dbgate.yml`](docker-compose-dbgate.yml) + [`api/src/modules/db-manage/proxy.ts`](api/src/modules/db-manage/proxy.ts) at `/pg-dbmanage` with `DB_MANAGE_*` env vars
- Adminer/pgAdmin compose files are already deleted; only doc comments remain
- [`deploy/docker-compose-cloudbeaver.yml`](deploy/docker-compose-cloudbeaver.yml) exists locally but duplicates Postgres, uses `latest`, has no subpath/auth — and **`deploy/` is gitignored**, so it cannot be the canonical source

## Architecture changes

### 1. Docker — new overlay compose (repo root, tracked)

**Delete:** [`docker-compose-dbgate.yml`](docker-compose-dbgate.yml)

**Add:** `docker-compose-cloudbeaver.yml` (same multi-file pattern as DbGate):

```bash
docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml up -d
```

Key service settings:

| Setting | Value |
|---------|-------|
| Image | `dbeaver/cloudbeaver:<pinned-stable>` (not `latest`) |
| Host port | `127.0.0.1:8978:8978` |
| Depends on | existing `db` service from [`docker-compose.yml`](docker-compose.yml) |
| Volume | `induction-cloudbeaver-data` → `/opt/cloudbeaver/workspace` |

Environment on the CloudBeaver container:

```yaml
CLOUDBEAVER_ROOT_URI: /cloudbeaver/
CLOUDBEAVER_APP_ANONYMOUS_ACCESS_ENABLED: "false"
CLOUDBEAVER_APP_SUPPORTS_CUSTOM_CONNECTIONS: "false"
CLOUDBEAVER_APP_FORWARD_PROXY: "true"
CB_SERVER_NAME: PGDM Induction
CB_SERVER_URL: https://api.pgdminduction.nextgeninnov8.com/cloudbeaver/
CB_ADMIN_NAME: ${CLOUDBEAVER_ADMIN_USER}
CB_ADMIN_PASSWORD: ${CLOUDBEAVER_ADMIN_PASSWORD}
```

- `CB_*` vars skip CloudBeaver’s first-run wizard (all 4 required)
- `CLOUDBEAVER_ADMIN_*` live in **root `.env`** (Compose), separate from API Basic Auth
- Pre-wire Postgres via mounted `data-sources.json` at `cloudbeaver/GlobalConfiguration/.dbeaver/data-sources.json` pointing to Docker host `db:5432` with `${POSTGRES_USER}` / `${POSTGRES_PASSWORD}` / `${POSTGRES_DB}` (template generated at container start or checked in with compose env substitution)

**Remove:** local duplicate [`deploy/docker-compose-cloudbeaver.yml`](deploy/docker-compose-cloudbeaver.yml) (standalone Postgres + CloudBeaver conflicts with root compose)

### 2. API proxy — rewrite for CloudBeaver subpath

**Rename module:** `api/src/modules/db-manage/` → `api/src/modules/cloudbeaver/`

Rewrite [`proxy.ts`](api/src/modules/db-manage/proxy.ts) (currently DbGate-specific):

| DbGate (remove) | CloudBeaver (add) |
|-----------------|-------------------|
| Path `/pg-dbmanage` | Path `/cloudbeaver` |
| Strip prefix → upstream `/` | **Preserve prefix** → upstream `/cloudbeaver/...` |
| HTML rewrite (`dbgate_page`, `<base>`) | No HTML rewrite needed when `CLOUDBEAVER_ROOT_URI=/cloudbeaver/` |
| `DB_MANAGE_*` env | `CLOUDBEAVER_*` env |

Proxy mechanics (critical difference from DbGate):

- Express `app.use('/cloudbeaver', ...)` strips the mount prefix before forwarding
- CloudBeaver expects requests at `/cloudbeaver/*` when `CLOUDBEAVER_ROOT_URI=/cloudbeaver/`
- Use `http-proxy-middleware` `pathRewrite` to prepend prefix back: e.g. `'^/': '/cloudbeaver/'`
- Keep: rate limit (120/min), timing-safe Basic Auth, strip `Authorization` before upstream, WebSocket upgrade handler with same auth check
- Remove upstream `WWW-Authenticate` stripping only if CloudBeaver sends conflicting headers (test; may still be needed)

**Wire-up files:**
- [`api/src/app.ts`](api/src/app.ts) — import `mountCloudBeaverProxy`, update comment
- [`api/src/index.ts`](api/src/index.ts) — `getCloudBeaverUpgradeHandler()`
- [`api/src/config/env.ts`](api/src/config/env.ts) — replace `DB_MANAGE_*` with:

```ts
CLOUDBEAVER_ENABLED: envBool(false)
CLOUDBEAVER_UPSTREAM: z.string().url().optional()   // http://127.0.0.1:8978
CLOUDBEAVER_BASIC_USER: z.string().min(1).default('dbadmin')
CLOUDBEAVER_BASIC_PASSWORD: z.string().optional()
```

Remove unused `DB_MANAGE_STRIP_PREFIX`.

**Fail-closed behavior (unchanged intent):**
- `CLOUDBEAVER_ENABLED=false` → route not mounted (404)
- Enabled but password missing or `< 12` chars → route not mounted + console warning
- Enabled but upstream unset → route not mounted + console warning

### 3. Environment templates

**[`api/.env.example`](api/.env.example)** — replace DbGate block:

```env
# CloudBeaver UI at /cloudbeaver (docker-compose-cloudbeaver.yml)
# Route mounts only when ENABLED=true and BASIC_PASSWORD length >= 12
CLOUDBEAVER_ENABLED=true
CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8978
CLOUDBEAVER_BASIC_USER=dbadmin
CLOUDBEAVER_BASIC_PASSWORD=replace-with-long-secret
```

**[`.env.example`](.env.example)** — add CloudBeaver admin (Compose-only, second login):

```env
# CloudBeaver internal admin (second login after API Basic Auth)
CLOUDBEAVER_ADMIN_USER=cbadmin
CLOUDBEAVER_ADMIN_PASSWORD=replace-with-strong-password
```

Production (`api/.env.prod`): set `CLOUDBEAVER_ENABLED=true` when DB UI is needed on VPS; use strong distinct passwords for Basic Auth vs CloudBeaver admin.

### 4. Nginx (production VPS)

Existing catch-all in `deploy/nginx/api.pgdm.http2.conf.example` proxies to `:3001`, so `/cloudbeaver` reaches the API once the proxy exists. Add a **dedicated location block** for WebSocket reliability:

```nginx
location /cloudbeaver/ {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 600s;
}
```

Note: `deploy/` is gitignored — document this snippet in [`VPS_API_DEPLOYMENT.md`](VPS_API_DEPLOYMENT.md) and apply manually on the VPS (`/etc/nginx/conf.d/api.pgdm.http2.conf`).

### 5. Documentation cleanup

Update references in:
- [`README.md`](README.md) — CloudBeaver section at `/cloudbeaver`, port **8978**, remove Adminer/pgAdmin/DbGate mentions
- [`VPS_API_DEPLOYMENT.md`](VPS_API_DEPLOYMENT.md) — replace port **8081**/DbGate teardown with **8978**/CloudBeaver; prod enable steps; nginx WebSocket block
- [`.env.example`](.env.example) — remove “optional DbGate” comment

Leave stale `.cursor/plans/*` files untouched (historical).

## Files summary

| Action | File |
|--------|------|
| Delete | `docker-compose-dbgate.yml` |
| Delete | `api/src/modules/db-manage/proxy.ts` (after rename) |
| Add | `docker-compose-cloudbeaver.yml` |
| Add | `cloudbeaver/data-sources.json` (or template + init) |
| Rewrite | `api/src/modules/cloudbeaver/proxy.ts` |
| Modify | `api/src/config/env.ts`, `api/src/app.ts`, `api/src/index.ts` |
| Modify | `api/.env.example`, `.env.example`, `README.md`, `VPS_API_DEPLOYMENT.md` |
| Manual VPS | nginx conf + `docker compose ... cloudbeaver` + restart API |

## Production rollout (VPS)

1. Pull changes; remove old DbGate container: `docker rm -f induction-dbgate`
2. Set root `.env` with `CLOUDBEAVER_ADMIN_*` + existing `POSTGRES_*`
3. Set `api/.env.prod` with `CLOUDBEAVER_ENABLED=true`, upstream, Basic Auth creds
4. Start CloudBeaver: `docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml up -d cloudbeaver`
5. Rebuild/restart API: `npm run build && pm2 restart induction-api`
6. Apply nginx `/cloudbeaver/` location + `nginx -t && systemctl reload nginx`
7. Verify: `https://api.pgdminduction.nextgeninnov8.com/cloudbeaver/` → Basic Auth prompt → CloudBeaver login → **Induction Postgres** connection

## Security checklist

- CloudBeaver bound to `127.0.0.1:8978` only (not public)
- API Basic Auth required before any CloudBeaver HTML/WS reaches the browser
- Anonymous access disabled; custom connections disabled
- Distinct passwords: API Basic Auth vs CloudBeaver admin vs Postgres
- Rate limiting on `/cloudbeaver` mount
- No credentials in git — templates only in `.env.example`

## Verification (local)

1. `docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml up -d`
2. Set `CLOUDBEAVER_*` in `api/.env.dev`; restart API
3. `http://localhost:3001/cloudbeaver/` → Basic Auth → CloudBeaver login → connect to Induction Postgres
4. With `CLOUDBEAVER_ENABLED=false` or weak password → `/cloudbeaver` returns 404 (not mounted)
