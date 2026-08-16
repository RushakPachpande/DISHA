# VPS API production deployment

Operator runbook to host the **PGDM Induction API** on the Ubuntu VPS beside LevelUP, publicly at:

**`https://api.pgdminduction.nextgeninnov8.com`**

Student and admin frontends are **not** deployed on this VPS (Azure Static Web Apps). This document covers the API only.

Related templates in-repo:

- [`deploy/nginx/api.pgdm.http2.conf.example`](deploy/nginx/api.pgdm.http2.conf.example)
- [`deploy/ecosystem.config.cjs`](deploy/ecosystem.config.cjs)
- [`api/.env.example`](api/.env.example)
- Broader overview: [`deploy/README.md`](deploy/README.md)

---

## Target layout

| Item | Value |
|------|--------|
| Public API URL | `https://api.pgdminduction.nextgeninnov8.com` |
| App root on VPS | `/var/www/html/PGDM` |
| API working directory | `/var/www/html/PGDM/api` |
| Node listen address | `127.0.0.1:3001` (LevelUP already uses `:3000`) |
| Process manager | PM2 app name `induction-api` |
| Nginx config (live) | `/etc/nginx/conf.d/api.pgdm.http2.conf` |
| Separate Postgres DB | Required (do **not** reuse LevelUP’s database) |

```
Internet
   |
HTTPS (Nginx on VPS)
   |
api.pgdminduction.nextgeninnov8.com
   |
proxy_pass http://127.0.0.1:3001
   |
PM2: induction-api  →  /var/www/html/PGDM/api/dist/index.js
```

---

## Official references (follow these; do not improvise)

Use these docs when a step needs detail beyond this runbook:

| Topic | Official doc |
|-------|----------------|
| Nginx reverse proxy | [NGINX Admin Guide — Reverse Proxy](https://docs.nginx.com/nginx/admin-guide/web-server/reverse-proxy/) |
| Nginx `proxy_pass` / headers | [Module ngx_http_proxy_module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) |
| Nginx HTTP/2 | [Module ngx_http_v2_module](https://nginx.org/en/docs/http/ngx_http_v2_module.html) |
| Nginx config test / reload | [Controlling nginx](https://nginx.org/en/docs/beginners_guide.html#control) — always `nginx -t` before reload |
| Certbot + Nginx plugin | [Certbot — Nginx](https://eff-certbot.readthedocs.io/en/stable/using.html#nginx) |
| Certbot install (Ubuntu 22.04 + Nginx) | [Certbot instructions (nginx, Ubuntu 22.04)](https://certbot.eff.org/instructions?ws=nginx&os=ubuntujammy) |
| Let’s Encrypt rate limits | [Rate Limits](https://letsencrypt.org/docs/rate-limits/) |
| Node Version Manager | [nvm README](https://github.com/nvm-sh/nvm#installing-and-updating) |
| `npm ci` | [npm-ci](https://docs.npmjs.com/cli/v10/commands/npm-ci) |
| PM2 quick start | [PM2 Quick Start](https://pm2.keymetrics.io/docs/usage/quick-start/) |
| PM2 ecosystem file | [Application Declaration](https://pm2.keymetrics.io/docs/usage/application-declaration/) |
| PM2 startup on boot | [Startup Script](https://pm2.keymetrics.io/docs/usage/startup/) |
| Prisma production migrate | [`prisma migrate deploy`](https://www.prisma.io/docs/cli/migrate/deploy) |
| Prisma migrate in production | [Development and production](https://www.prisma.io/docs/orm/prisma-migrate/workflows/development-and-production) |
| Express `trust proxy` (why `X-Forwarded-Proto` matters) | [Express behind proxies](https://expressjs.com/en/guide/behind-proxies.html) |

---

## Prerequisites (confirm before changing anything)

SSH into the VPS. Confirm LevelUP stack is healthy so you only **add** Induction beside it.

```bash
lsb_release -a          # Ubuntu 22.04 LTS
nginx -v
nginx -V 2>&1 | grep http_v2
node -v                 # v24.x (see repo .nvmrc)
pm2 -v
pm2 status              # levelup-api should be online
sudo ss -tlnp | grep -E ':3000|:3001|:5432|:5433'   # LevelUP: 3000/5432; Induction needs free 3001/5433
```

Nginx on this box uses the **official Nginx package** layout:

```text
/etc/nginx/conf.d/
```

Do **not** put site configs in `/etc/nginx/sites-enabled/` unless you intentionally use Ubuntu’s packaged Nginx layout.

Backup Nginx before editing (Certbot also recommends backups when using `--nginx`):

```bash
sudo cp -a /etc/nginx /etc/nginx.backup.$(date +%F)
```

Firewall must allow SSH, HTTP, and HTTPS (UFW example):

```bash
sudo ufw status
# Expect OpenSSH, 80/tcp, 443/tcp allowed
```

If Node 24, PM2, Nginx, or Certbot are missing, install them using the official docs linked above — not ad-hoc package mixes.

---

## Step 1 — DNS (must be done before TLS)

Create an **A record** (or AAAA if you use IPv6) for:

```text
api.pgdminduction.nextgeninnov8.com  →  <this VPS public IPv4>
```

Student (`pgdminduction.nextgeninnov8.com`) and admin (`admin.pgdminduction.nextgeninnov8.com`) stay on **Azure SWA** — do not point those at this VPS.

Verify from the VPS or your laptop:

```bash
dig +short api.pgdminduction.nextgeninnov8.com
# Must equal this VPS public IP
```

Certbot’s HTTP-01 challenge requires port **80** reachable and DNS already correct ([Certbot Nginx plugin](https://eff-certbot.readthedocs.io/en/stable/using.html#nginx)).

---

## Step 2 — Place the application on disk

```bash
sudo mkdir -p /var/www/html/PGDM
sudo chown -R "$USER":"$USER" /var/www/html/PGDM
```

Clone or sync **this repository** into `/var/www/html/PGDM` so that these paths exist:

```text
/var/www/html/PGDM/api/
/var/www/html/PGDM/deploy/
```

Example (replace with your real remote URL and branch):

```bash
cd /var/www/html
git clone <REPO_URL> PGDM
cd /var/www/html/PGDM
git checkout <production-branch>
git pull
```

If the tree already exists, `git pull` is enough.

---

## Step 3 — Postgres (separate database)

Create a **dedicated** database and role for Induction. Do not point `DATABASE_URL` at LevelUP’s database.

Example with local Postgres (adjust host/user if you use Docker Compose or a managed DB):

```bash
sudo -u postgres psql -c "CREATE USER induction WITH PASSWORD 'REPLACE_WITH_STRONG_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE induction OWNER induction;"
```

Connection string shape (see [`api/.env.example`](api/.env.example)):

```text
postgresql://induction:REPLACE_WITH_STRONG_PASSWORD@127.0.0.1:5433/induction?schema=public
```

### Optional DB UI (`/pg-dbmanage`) on the VPS

DbGate binds to **127.0.0.1:8081** only ([`docker-compose-dbgate.yml`](docker-compose-dbgate.yml)). The API reverse-proxies it at `/pg-dbmanage` behind HTTP Basic Auth (`DB_MANAGE_*` in `api/.env`, with `DB_MANAGE_STRIP_PREFIX=true`). Prefer starting the overlay only when you need it, then stopping it — do not leave a DB UI running 24/7 on production. Use a strong `DB_MANAGE_BASIC_PASSWORD` (≥ 12 chars) or leave `DB_MANAGE_ENABLED` unset so the route is not mounted. See root [`README.md`](README.md).

---

## Step 4 — Production environment file

```bash
cd /var/www/html/PGDM/api
cp .env.example .env
nano .env   # or vim
```

Set **at least** the following for production (values must match real SWA domains):

```env
NODE_ENV=production
HOST=127.0.0.1
PORT=3001

DATABASE_URL=postgresql://induction:REPLACE_WITH_STRONG_PASSWORD@127.0.0.1:5433/induction?schema=public
JWT_SECRET=REPLACE_WITH_LONG_RANDOM_SECRET_MIN_32_CHARS
JWT_EXPIRES_IN=15m

UPLOAD_DIR=./uploads
MEDIA_DIR=./media

CORS_ORIGIN=https://pgdminduction.nextgeninnov8.com,https://admin.pgdminduction.nextgeninnov8.com
CORS_ALLOW_PRIVATE_NETWORK=false
STUDENT_APP_URL=https://pgdminduction.nextgeninnov8.com
ADMIN_APP_URL=https://admin.pgdminduction.nextgeninnov8.com
```

Rules:

- Never commit `.env`.
- `HOST=127.0.0.1` so only Nginx (not the public internet) reaches Node.
- `PORT=3001` must stay free of LevelUP’s `:3000`.
- CORS origins must be **exact** SWA origins (scheme + host, no trailing slash).

Create writable upload/media dirs:

```bash
mkdir -p uploads media/chairman
```

---

## Step 5 — Install, migrate, build

Use Node **24** (repo [`.nvmrc`](.nvmrc)). With nvm:

```bash
cd /var/www/html/PGDM/api
nvm use
node -v   # must be v24.x
```

Install and build ([`npm ci`](https://docs.npmjs.com/cli/v10/commands/npm-ci), [`prisma migrate deploy`](https://www.prisma.io/docs/cli/migrate/deploy)):

```bash
npm ci
npx prisma migrate deploy
npm run build
```

Confirm output exists:

```bash
test -f dist/index.js && echo "build ok"
```

Local smoke (optional, before Nginx):

```bash
NODE_ENV=production node dist/index.js &
sleep 1
curl -sS http://127.0.0.1:3001/health
kill %1
```

Expected JSON includes service `induction-api`.

---

## Step 6 — Start with PM2

Ecosystem file: [`deploy/ecosystem.config.cjs`](deploy/ecosystem.config.cjs)  
PM2 docs: [Quick Start](https://pm2.keymetrics.io/docs/usage/quick-start/), [ecosystem file](https://pm2.keymetrics.io/docs/usage/application-declaration/).

```bash
cd /var/www/html/PGDM/api
pm2 start ../deploy/ecosystem.config.cjs
pm2 status
pm2 logs induction-api --lines 50
pm2 save
```

Expect `induction-api` **online**. `levelup-api` must remain online on `:3000`.

If this VPS already has `pm2 startup` from LevelUP, do **not** re-run it. If PM2 does not survive reboot, follow [PM2 Startup Script](https://pm2.keymetrics.io/docs/usage/startup/) once for the user that runs PM2 (use the exact command PM2 prints).

Verify listen:

```bash
sudo ss -tlnp | grep 3001
```

---

## Step 7 — Nginx reverse proxy (HTTP first, then TLS)

**Do not** enable the HTTPS `ssl_certificate` paths until certificates exist. Otherwise `nginx -t` fails because `/etc/letsencrypt/live/api.pgdminduction.nextgeninnov8.com/` is missing.

### 7a — Install an HTTP-only server block

Create `/etc/nginx/conf.d/api.pgdm.http2.conf` with **only** port 80 first (proxy to the running API). This matches Certbot’s Nginx plugin flow ([Certbot — Nginx](https://eff-certbot.readthedocs.io/en/stable/using.html#nginx)): a working `server_name` on port 80, then Certbot obtains and installs the certificate.

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name api.pgdminduction.nextgeninnov8.com;

    client_max_body_size 20m;

    location /api/reports/export {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
    }

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
        proxy_read_timeout 120s;
    }
}
```

```bash
sudo nginx -t
sudo systemctl reload nginx
```

HTTP smoke test:

```bash
curl -sS -H "Host: api.pgdminduction.nextgeninnov8.com" http://127.0.0.1/health
# or from outside once DNS propagates:
curl -sS http://api.pgdminduction.nextgeninnov8.com/health
```

Leave LevelUP’s existing `api.levelup.*` config untouched.

### 7b — Obtain and install Let’s Encrypt certificate

Follow [Certbot Ubuntu 22.04 + Nginx](https://certbot.eff.org/instructions?ws=nginx&os=ubuntujammy) if the `certbot` package/`python3-certbot-nginx` is not installed yet.

Then:

```bash
sudo certbot --nginx -d api.pgdminduction.nextgeninnov8.com
```

Certbot will modify the Nginx server block to add SSL and redirect HTTP → HTTPS ([plugin behaviour](https://eff-certbot.readthedocs.io/en/stable/using.html#nginx)). If something goes wrong: `sudo certbot --nginx rollback` (same page).

Verify certificates:

```bash
sudo certbot certificates
sudo certbot renew --dry-run
```

### 7c — Align HTTPS config with the repo example

After Certbot succeeds, open `/etc/nginx/conf.d/api.pgdm.http2.conf` and confirm it still matches the intent of [`deploy/nginx/api.pgdm.http2.conf.example`](deploy/nginx/api.pgdm.http2.conf.example):

- `server_name api.pgdminduction.nextgeninnov8.com`
- `proxy_pass http://127.0.0.1:3001` (not `:3000`)
- `X-Forwarded-Proto` / `X-Forwarded-For` / `Host` set ([Express behind proxies](https://expressjs.com/en/guide/behind-proxies.html); required for secure cookies)
- Long timeout on `/api/reports/export` (600s)
- Prefer `http2 on;` on the SSL listen directives ([ngx_http_v2_module](https://nginx.org/en/docs/http/ngx_http_v2_module.html))

If Certbot left a thin config, you may replace the file contents with the full example **after** certificates exist (paths under `/etc/letsencrypt/live/api.pgdminduction.nextgeninnov8.com/` will then be valid), then:

```bash
sudo nginx -t
sudo systemctl reload nginx
```

---

## Step 8 — Production smoke tests

```bash
curl -sS https://api.pgdminduction.nextgeninnov8.com/health
curl -I --http2 https://api.pgdminduction.nextgeninnov8.com/health
```

Expect HTTP/2 and a healthy JSON body.

From a browser or curl with CORS headers, confirm the API allows the SWA origins (login will be verified after frontends are deployed).

---

## Step 9 — Ownership / permissions

```bash
sudo chown -R www-data:www-data /var/www/html/PGDM
```

If PM2 runs as your deploy user (not `www-data`), either:

- run PM2 as `www-data`, or  
- ensure that user can read the tree and write `api/uploads` and `api/media`.

Do not lock yourself out of `git pull` — keep a deploy user that can update the repo, or use a documented deploy script with correct ownership after each release.

---

## Ongoing API releases (manual; no GitHub Action for API)

```bash
cd /var/www/html/PGDM
git pull
cd api
nvm use
npm ci
npx prisma migrate deploy
npm run build
pm2 restart induction-api
pm2 logs induction-api --lines 30
curl -sS https://api.pgdminduction.nextgeninnov8.com/health
```

### Optional: reset student/activity data before a live induction

To clear **students, attendance, leaderboards (quiz attempts), re-attempts, and reports** while **keeping quizzes, groups, chairman mappings, admin users, specializations, and system settings**:

```bash
cd /var/www/html/PGDM/api
# DEV_PRUNE_PASSWORD must be set in api/.env (or the process env)
npm run prune:all
# Enter the prune password when prompted
```

Media files under `api/media/chairman/` are not deleted. Other prune targets (`students`, `reports`, `attendance`, etc.) remain development-only.

---

## Checklist

```
[ ] DNS A record: api.pgdminduction.nextgeninnov8.com → this VPS
[ ] Code at /var/www/html/PGDM (api/ + deploy/)
[ ] Separate Postgres DB + DATABASE_URL
[ ] api/.env: HOST=127.0.0.1 PORT=3001 CORS + STUDENT/ADMIN URLs
[ ] npm ci && prisma migrate deploy && npm run build
[ ] pm2: induction-api online on :3001; levelup-api still on :3000
[ ] Nginx HTTP proxy works, then certbot --nginx for the API host
[ ] HTTPS /health returns 200 over HTTP/2
[ ] nginx -t clean; certbot renew --dry-run OK
[ ] uploads/ and media/ writable by the API process user
```

---

## Frontends (out of scope here, but required for end-to-end)

After the API is live:

1. Deploy student SWA → `https://pgdminduction.nextgeninnov8.com` (manual workflow [`.github/workflows/azure-swa-student.yml`](.github/workflows/azure-swa-student.yml)).
2. Deploy admin SWA → `https://admin.pgdminduction.nextgeninnov8.com` (manual workflow [`.github/workflows/azure-swa-admin.yml`](.github/workflows/azure-swa-admin.yml)).
3. Both builds already set `VITE_API_URL=https://api.pgdminduction.nextgeninnov8.com`.
4. Verify login + refresh cookie from each SWA origin (API uses `SameSite=None; Secure` in production).

---

## Quick troubleshooting

| Symptom | Check |
|---------|--------|
| `nginx -t` fails on missing PEM files | Certificates not issued yet — use Step 7a HTTP-only first, then Certbot |
| Certbot challenge fails | DNS not pointing here; port 80 blocked; wrong `server_name` |
| 502 Bad Gateway | `pm2 status`; `ss -tlnp \| grep 3001`; API crashed — `pm2 logs induction-api` |
| CORS errors from SWA | Exact origins in `CORS_ORIGIN`; no trailing slash; rebuild not required for API CORS |
| Cookies not sent from SWA | HTTPS on API; `X-Forwarded-Proto` present; `NODE_ENV=production` |
| Port conflict | Something else on 3001; LevelUP must stay on 3000 only |
