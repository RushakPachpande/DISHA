# PGDM Induction Production Deployment Guide

**Same VPS as BrainPulses + n8n (API + Admin + Student static):** use  
**[`SAME_VPS_DEPLOY.md`](./SAME_VPS_DEPLOY.md)** — Initial setup + Update setup.  
Clone path `/root/apps/Disha`, SPAs in `/var/www/disha/{admin,student}`, PM2 on `:3001`.

This document is a short overview of the older API-on-VPS + Azure SWA topology. For a **full VPS API runbook** — including inventory of a previous install, backup, teardown, certificate delete/renew, and clean redeploy — use:

**[`VPS_API_DEPLOYMENT.md`](../VPS_API_DEPLOYMENT.md)** (Phases A–G)

For **database backup and restore** — what to run before a destructive command, and how to
get data back afterwards — use:

**[`DATABASE_BACKUP_RESTORE.md`](DATABASE_BACKUP_RESTORE.md)**

Target environment:

- Ubuntu 22.04 LTS
- Nginx latest stable (already serving LevelUP)
- Node.js 24
- PM2 process manager
- Let's Encrypt SSL
- HTTPS + HTTP/2

Frontends are **not** served from this VPS. Student and admin are Azure Static Web Apps. Only the API runs here, beside `levelup-api`.

---

# Production Architecture

```
Internet
   |
HTTPS + HTTP/2
   |
   +-- Azure SWA  pgdminduction.nextgeninnov8.com          (student)
   +-- Azure SWA  admin.pgdminduction.nextgeninnov8.com    (admin)
   |
   +-- Nginx on VPS
         |
         +-- api.levelup.fureinc.com          -> 127.0.0.1:3000  (levelup-api)
         +-- api.pgdminduction.nextgeninnov8.com -> 127.0.0.1:3001  (induction-api)
```

VPS layout:

```
/var/www/html/LevelUP/     # existing LevelUP API
/var/www/html/PGDM/
├── api/                   # .env, dist/, media/
└── deploy/                # ecosystem + nginx examples
```

Do not copy SPA `dist/` onto this VPS. Do not reuse the LevelUP Postgres database.

---

# Hosts

| Piece | Public URL | Where it runs |
|-------|------------|---------------|
| API | `https://api.pgdminduction.nextgeninnov8.com` | VPS, `127.0.0.1:3001` |
| Student | `https://pgdminduction.nextgeninnov8.com` | Azure Static Web App |
| Admin | `https://admin.pgdminduction.nextgeninnov8.com` | Azure Static Web App |

---

# Prerequisites (already on this VPS from LevelUP)

Confirm before adding Induction:

```bash
lsb_release -a          # Ubuntu 22.04 LTS
nginx -v
nginx -V 2>&1 | grep http_v2
node -v                 # v24.x
pm2 -v
pm2 status              # levelup-api running
```

Nginx config directory (official Nginx package):

```
/etc/nginx/conf.d/
```

Do not use `/etc/nginx/sites-enabled/` unless this box uses Ubuntu's default Nginx package.

If Node, Nginx, PM2, certbot, or the firewall are missing, install them the same way as LevelUP (official Nginx repo, NVM Node 24, `npm install -g pm2`, UFW 22/80/443).

---

# 1. Clone or sync the app

```bash
sudo mkdir -p /var/www/html/PGDM
sudo chown -R www-data:www-data /var/www/html/PGDM
```

Clone or pull the repository into `/var/www/html/PGDM` as the deploy user. The API working directory must be `/var/www/html/PGDM/api`.

---

# 2. Postgres

Use a **separate** database from LevelUP. Prefer this repo’s Compose (`docker compose up -d db`), which publishes Postgres on host **`127.0.0.1:5433`** so LevelUP can keep **5432**.

Set `DATABASE_URL` in `api/.env` to use port **5433**. Never commit that file.

---

# 3. API environment

Create `/var/www/html/PGDM/api/.env.prod` from `api/.env.prod.example` (preferred over `.env`). Production values:

```env
NODE_ENV=production
HOST=127.0.0.1
PORT=3001
DATABASE_URL=postgresql://induction:REPLACE_WITH_STRONG_PASSWORD@127.0.0.1:5433/induction?schema=public
CORS_ORIGIN=https://pgdminduction.nextgeninnov8.com,https://admin.pgdminduction.nextgeninnov8.com
CORS_ALLOW_PRIVATE_NETWORK=false
STUDENT_APP_URL=https://pgdminduction.nextgeninnov8.com
ADMIN_APP_URL=https://admin.pgdminduction.nextgeninnov8.com
```

Also set `JWT_SECRET` (min 32 chars), `JWT_EXPIRES_IN`, `UPLOAD_DIR`, and `MEDIA_DIR`. Postgres Compose publishes host **5433** (LevelUP keeps **5432**).

Refresh cookies are `SameSite=None; Secure` in production so Azure SWA origins can send them to this API. Nginx must forward `X-Forwarded-Proto` (included in the example config) because `trust proxy` is enabled.

---

# 4. Build and start the API (PM2)

```bash
cd /var/www/html/PGDM/api
npm ci
npx prisma migrate deploy
npm run build
pm2 start ../deploy/ecosystem.config.cjs
pm2 save
```

If `pm2 startup` was already configured for LevelUP, do not run it again.

Check:

```bash
pm2 status
pm2 logs induction-api
```

Expected: `levelup-api` on :3000 and `induction-api` on :3001.

Optional systemd fallback: copy `deploy/induction-api.service.example` to `/etc/systemd/system/induction-api.service`. Prefer PM2 on this VPS.

---

# 5. Nginx

```bash
sudo cp /var/www/html/PGDM/deploy/nginx/api.pgdm.http2.conf.example \
  /etc/nginx/conf.d/api.pgdm.http2.conf
sudo nginx -t
sudo systemctl reload nginx
```

Template: `deploy/nginx/api.pgdm.http2.conf.example`

- `server_name api.pgdminduction.nextgeninnov8.com`
- `proxy_pass http://127.0.0.1:3001`
- `/api/reports/export` read timeout 600s
- Forwards `X-Forwarded-Proto` / `X-Forwarded-For` / `Host`

Leave the existing LevelUP `api.levelup.*` server block unchanged.

---

# 6. DNS

Point only the API hostname at this VPS:

```
api.pgdminduction.nextgeninnov8.com  -> VPS public IP
```

Student and admin custom domains stay on Azure Static Web Apps.

```bash
dig api.pgdminduction.nextgeninnov8.com +short
```

---

# 7. TLS

After DNS resolves:

```bash
sudo certbot --nginx -d api.pgdminduction.nextgeninnov8.com
sudo certbot certificates
sudo certbot renew --dry-run
```

If certbot rewrites the copied nginx file, keep `http2 on`, the `:3001` upstream, and the forwarded headers.

---

# 8. Smoke test

```bash
curl -sS https://api.pgdminduction.nextgeninnov8.com/health
curl -I --http2 https://api.pgdminduction.nextgeninnov8.com/health
```

Expected: JSON health payload and `HTTP/2 200`.

---

# 9. Permissions

```bash
sudo chown -R www-data:www-data /var/www/html/PGDM
```

Ensure `media/` (including `media/chairman` and `media/questions`) is writable by the process user (`www-data` or the PM2 user).

---

# 10. API release loop (manual)

There is no GitHub Action for the API.

```bash
cd /var/www/html/PGDM
git pull
cd api
npm ci
npx prisma migrate deploy
npm run build
pm2 restart induction-api
```

---

# 11. Azure Static Web Apps (one-time)

1. Create two SWA resources (student + admin).
2. Add custom domains:
   - Student: `pgdminduction.nextgeninnov8.com`
   - Admin: `admin.pgdminduction.nextgeninnov8.com`
3. Store deployment tokens in GitHub secrets:
   - `AZURE_STATIC_WEB_APPS_API_TOKEN_CLIENT`
   - `AZURE_STATIC_WEB_APPS_API_TOKEN_ADMIN`
4. Use GitHub Environment `production`.

CI is **manual only** (`workflow_dispatch`). There is no on-push or PR-close deploy.

- Student: `.github/workflows/azure-swa-student.yml`
- Admin: `.github/workflows/azure-swa-admin.yml`

Both bake `VITE_API_URL=https://api.pgdminduction.nextgeninnov8.com` at build time.

Deploy:

1. GitHub → Actions → **Deploy Student Portal to Azure SWA** (or Admin) → **Run workflow**
2. Confirm the built app calls `https://api.pgdminduction.nextgeninnov8.com/api/...`
3. Confirm login and token refresh work from each SWA origin (cross-site cookies).

SPA deep links use `staticwebapp.config.json` (copied from `student/public` and `admin/public` into `dist`).

---

# 12. Production checklist

```
[ ] induction-api PM2 process on :3001 (levelup-api still on :3000)
[ ] Separate Postgres database (not LevelUP)
[ ] api/.env CORS_ORIGIN + STUDENT_APP_URL + ADMIN_APP_URL
[ ] Nginx conf.d/api.pgdm.http2.conf proxies to :3001
[ ] DNS for api.pgdminduction.nextgeninnov8.com
[ ] Let's Encrypt cert for the API host
[ ] GET /health over HTTPS HTTP/2
[ ] Student SWA custom domain + manual workflow
[ ] Admin SWA custom domain + manual workflow
[ ] Login / refresh from both SWA origins
[ ] Certbot renewal dry-run
```

---

# Useful commands

## Nginx

```bash
sudo nginx -t
sudo systemctl reload nginx
sudo systemctl status nginx
```

## PM2

```bash
pm2 status
pm2 logs induction-api
pm2 restart induction-api
```

## SSL

```bash
sudo certbot certificates
sudo certbot renew
```

---

# Repository deploy files

```
deploy/
├── nginx/
│   └── api.pgdm.http2.conf.example
├── ecosystem.config.cjs
├── induction-api.service.example
└── README.md
```
