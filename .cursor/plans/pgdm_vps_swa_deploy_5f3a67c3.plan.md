---
name: PGDM VPS SWA Deploy
overview: "Adapt the LevelUP-style hybrid deploy for PGDM Induction: API on the same Ubuntu VPS under `/var/www/html/PGDM` (PM2 on port 3001, Nginx → `api.pgdminduction.nextgeninnov8.com`), student/admin on separate Azure Static Web Apps with manual `workflow_dispatch` CI only."
todos:
  - id: fix-swa-workflows
    content: Set both SWA workflows VITE_API_URL to https://api.pgdminduction.nextgeninnov8.com; keep workflow_dispatch only
    status: completed
  - id: swa-spa-fallback
    content: Add student/admin staticwebapp.config.json SPA navigationFallback if missing
    status: completed
  - id: deploy-artifacts
    content: "Rewrite deploy/ for PGDM: README, ecosystem.config.cjs (port 3001 /var/www/html/PGDM), nginx api.pgdm.http2 example, optional systemd unit"
    status: completed
  - id: cookie-cors-note
    content: Document CORS/env for SWA hosts; verify or fix SameSite for cross-origin refresh cookies if needed
    status: completed
isProject: false
---

# PGDM Induction deployment (VPS API + Azure SWA)

## Target architecture

```mermaid
flowchart LR
  Internet --> Nginx
  subgraph vps [Ubuntu_22_04_VPS]
    Nginx -->|"api.levelup... → :3000"| LevelUpAPI[levelup-api]
    Nginx -->|"api.pgdminduction... → :3001"| PgdmAPI[induction-api]
    LevelUpDir["/var/www/html/LevelUP"]
    PgdmDir["/var/www/html/PGDM"]
  end
  StudentSWA["Azure SWA\npgdminduction.nextgeninnov8.com"] -->|"VITE_API_URL"| Nginx
  AdminSWA["Azure SWA\nadmin.pgdminduction.nextgeninnov8.com"] -->|"VITE_API_URL"| Nginx
```

| Piece | Host / path | Notes |
|-------|-------------|--------|
| API | `https://api.pgdminduction.nextgeninnov8.com` → `127.0.0.1:3001` | Beside LevelUP (`:3000`) |
| Student SWA | `https://pgdminduction.nextgeninnov8.com` | Manual GitHub Action |
| Admin SWA | `https://admin.pgdminduction.nextgeninnov8.com` | Manual GitHub Action |
| App root on VPS | `/var/www/html/PGDM/` | Mirror of LevelUP layout |

No API GitHub deploy workflow (same as LevelUP): release API by git pull / build / `pm2 restart` on the VPS.

---

## 1. Fix frontend CI (already present, URLs wrong)

Both workflows already use **`on: workflow_dispatch` only** (no push/PR) — keep that.

Update baked-in API origin so **both** apps point at the API host (not the SPA hosts):

- [`\.github/workflows/azure-swa-client.yml`](.github/workflows/azure-swa-client.yml): `VITE_API_URL: https://api.pgdminduction.nextgeninnov8.com`
- [`\.github/workflows/azure-swa-admin.yml`](.github/workflows/azure-swa-admin.yml): same `VITE_API_URL`

Leave secrets as-is:

- `AZURE_STATIC_WEB_APPS_API_TOKEN_CLIENT`
- `AZURE_STATIC_WEB_APPS_API_TOKEN_ADMIN`
- GitHub Environment: `production`

Optional but recommended for client-side routing: add `staticwebapp.config.json` under [`student/public/`](student/public/) and [`admin/public/`](admin/public/) with SPA navigation fallback (`navigationFallback` → `/index.html`), so deep links work on Azure SWA.

---

## 2. Rebrand / add PGDM deploy artifacts under `deploy/`

Today [`deploy/`](deploy/) is still LevelUP-named. Replace/adapt for Induction while documenting coexistence with LevelUP on the same box.

| Deliverable | Purpose |
|-------------|---------|
| [`deploy/README.md`](deploy/README.md) | PGDM Induction production guide: hybrid SWA + VPS API, Node 24, PM2, Nginx HTTP/2, certbot, deploy/restart steps beside LevelUP |
| [`deploy/ecosystem.config.cjs`](deploy/ecosystem.config.cjs) | PM2 app `induction-api`, `cwd: /var/www/html/PGDM/api`, `script: dist/index.js`, `instances: 1` |
| [`deploy/nginx/api.pgdm.http2.conf.example`](deploy/nginx/api.pgdm.http2.conf.example) | Clone of LevelUP nginx example; `server_name api.pgdminduction.nextgeninnov8.com`; `proxy_pass http://127.0.0.1:3001`; keep long timeout for `/api/reports/export` |
| [`deploy/induction-api.service.example`](deploy/induction-api.service.example) | Optional systemd fallback (docs prefer PM2) |

Remove or stop treating LevelUP-only filenames as the source of truth in this repo (`levelup-api.service.example`, `api.levelup.http2.conf.example`) — either delete after PGDM equivalents exist, or keep briefly as reference and point README only at PGDM files. Prefer **PGDM-named files only** so operators are not confused.

VPS layout to document:

```text
/var/www/html/PGDM/
├── api/                 # .env, dist/, uploads/, media/
├── deploy/              # ecosystem + nginx examples (from repo)
└── (no SPA dist — frontends live on Azure SWA)
```

---

## 3. VPS operator steps (documented in README; not automated)

Assumes LevelUP stack already healthy (Nginx, Node, certbot, PM2).

1. **Clone / sync** repo to `/var/www/html/PGDM` (`www-data` ownership as with LevelUP).
2. **Postgres**: separate DB (e.g. `induction`) — do not reuse LevelUP DB; set `DATABASE_URL` in `api/.env`.
3. **API env** (`api/.env`, never commit):  
   `NODE_ENV=production`, `HOST=127.0.0.1`, `PORT=3001`,  
   `CORS_ORIGIN=https://pgdminduction.nextgeninnov8.com,https://admin.pgdminduction.nextgeninnov8.com`,  
   `CORS_ALLOW_PRIVATE_NETWORK=false`,  
   `STUDENT_APP_URL` / `ADMIN_APP_URL` matching those origins, plus JWT/DB/upload paths.
4. **Build**: `cd api && npm ci && npx prisma migrate deploy && npm run build`
5. **PM2**: `pm2 start ../deploy/ecosystem.config.cjs` → `pm2 save` (ensure startup already configured from LevelUP).
6. **Nginx**: copy `api.pgdm.http2.conf.example` → `/etc/nginx/conf.d/`, `nginx -t`, reload.
7. **TLS**: `sudo certbot --nginx -d api.pgdminduction.nextgeninnov8.com`
8. **Smoke**: `curl -sS https://api.pgdminduction.nextgeninnov8.com/health`

API release loop (manual): `git pull` → `npm ci` → `prisma migrate deploy` → `npm run build` → `pm2 restart induction-api`.

---

## 4. Azure Static Web Apps (manual)

Already mirrored by workflows; README should list one-time Azure setup:

1. Create two SWA resources (student + admin).
2. Add custom domains above; store deployment tokens in GitHub secrets.
3. Run **Actions → Deploy Student/Admin Portal → Run workflow**.
4. Confirm built apps call `https://api.pgdminduction.nextgeninnov8.com/api/...`.

---

## 5. Cross-origin auth checklist (must work for SWA)

Frontends use `credentials: 'include'`; refresh cookies are host-only on the API with `sameSite: 'lax'` today ([`api/src/lib/auth-sessions.ts`](api/src/lib/auth-sessions.ts)).

With SWA origins ≠ API origin, **credentialed cross-site requests often need `SameSite=None; Secure`** in production. Plan includes:

- Verify login/refresh against real SWA domains after first deploy.
- If refresh cookies are dropped, change cookie options for production to `sameSite: 'none'` when `NODE_ENV=production` (and keep `secure: true`) — small API change, no frontend logic.

Also ensure Nginx forwards `X-Forwarded-Proto` (already in LevelUP example) so `trust proxy` + secure cookies behave correctly.

---

## Out of scope

- No on-push / PR-close workflows.
- No GitHub Action for API deploy.
- No shared monorepo packages; apps stay independent.
- No changes to LevelUP paths on the VPS beyond documenting coexistence.
- Do not read or write real `.env` files; only templates / README placeholders.
