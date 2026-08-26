# VPS API production deployment

Operator runbook to host the **PGDM Induction API** on the Ubuntu VPS beside LevelUP, publicly at:

**`https://api.pgdminduction.nextgeninnov8.com`**

Student and admin frontends are **not** deployed on this VPS (Azure Static Web Apps). This document covers the **API only**.

Use this guide for:

1. **First-time** install beside LevelUP  
2. **Clean redeploy** from the current repo state (remove / archive the old Induction install, renew TLS, bring the API up again)

Related files in-repo:

- [`deploy/nginx/api.pgdm.http2.conf.example`](deploy/nginx/api.pgdm.http2.conf.example)
- [`deploy/ecosystem.config.cjs`](deploy/ecosystem.config.cjs)
- [`api/.env.prod.example`](api/.env.prod.example) (copy to `api/.env.prod`)
- Root Compose: [`docker-compose.yml`](docker-compose.yml) (Postgres on host **5433**); env from [`.env.prod.example`](.env.prod.example)
- Overview: [`deploy/README.md`](deploy/README.md)

---

## Target layout

| Item | Value |
|------|--------|
| Public API URL | `https://api.pgdminduction.nextgeninnov8.com` |
| App root on VPS | `/var/www/html/PGDM2026` |
| API working directory | `/var/www/html/PGDM2026/api` |
| Preferred env file | `api/.env.prod` (falls back to `api/.env`) |
| Node listen address | `127.0.0.1:3001` (LevelUP already uses `:3000`) |
| Postgres (Docker) | Host `127.0.0.1:5433` → container `5432` |
| Process manager | PM2 app name `induction-api` |
| Nginx config (live) | `/etc/nginx/conf.d/api.pgdm.http2.conf` |
| TLS cert name | `api.pgdminduction.nextgeninnov8.com` (Let’s Encrypt) |

```
Internet
   |
HTTPS (Nginx on VPS)
   |
api.pgdminduction.nextgeninnov8.com
   |
proxy_pass http://127.0.0.1:3001
   |
PM2: induction-api  →  /var/www/html/PGDM2026/api/dist/index.js
   |
Postgres (Docker) 127.0.0.1:5433
```

**Never touch LevelUP** (`/var/www/html/LevelUP`, `levelup-api`, port **3000**, Postgres **5432**, LevelUP Nginx/certs).

---

## Recommended path for this redeploy

You already had Induction live once. Prefer this order:

| Phase | What you do |
|-------|-------------|
| **A** | Inventory what is already on the VPS |
| **B** | Back up secrets, media, DB, Nginx, cert metadata |
| **C** | Stop and remove Induction runtime pieces (leave LevelUP alone) |
| **D** | Decide: keep or wipe Postgres data; optionally delete old TLS cert |
| **E** | Place current code, env, DB, build, PM2 |
| **F** | Nginx HTTP → Certbot (new or renew) → HTTPS config |
| **G** | Smoke tests + checklist |

Do **not** skip backup if you care about existing students, media, or the old `.env`.

---

## Official references

| Topic | Official doc |
|-------|----------------|
| Nginx reverse proxy | [NGINX Admin Guide — Reverse Proxy](https://docs.nginx.com/nginx/admin-guide/web-server/reverse-proxy/) |
| Nginx `proxy_pass` / headers | [Module ngx_http_proxy_module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) |
| Nginx HTTP/2 | [Module ngx_http_v2_module](https://nginx.org/en/docs/http/ngx_http_v2_module.html) |
| Nginx config test / reload | [Controlling nginx](https://nginx.org/en/docs/beginners_guide.html#control) — always `nginx -t` before reload |
| Certbot + Nginx plugin | [Certbot — Nginx](https://eff-certbot.readthedocs.io/en/stable/using.html#nginx) |
| Certbot install (Ubuntu 22.04 + Nginx) | [Certbot instructions (nginx, Ubuntu 22.04)](https://certbot.eff.org/instructions?ws=nginx&os=ubuntujammy) |
| Delete / manage certs | [Certbot — managing certificates](https://eff-certbot.readthedocs.io/en/stable/using.html#managing-certificates) |
| Let’s Encrypt rate limits | [Rate Limits](https://letsencrypt.org/docs/rate-limits/) |
| Node Version Manager | [nvm README](https://github.com/nvm-sh/nvm#installing-and-updating) |
| `npm ci` | [npm-ci](https://docs.npmjs.com/cli/v10/commands/npm-ci) |
| PM2 quick start | [PM2 Quick Start](https://pm2.keymetrics.io/docs/usage/quick-start/) |
| PM2 ecosystem file | [Application Declaration](https://pm2.keymetrics.io/docs/usage/application-declaration/) |
| PM2 startup on boot | [Startup Script](https://pm2.keymetrics.io/docs/usage/startup/) |
| Prisma production migrate | [`prisma migrate deploy`](https://www.prisma.io/docs/cli/migrate/deploy) |
| Express behind proxies | [Express behind proxies](https://expressjs.com/en/guide/behind-proxies.html) |

---

# Phase A — Inventory (check previous things)

SSH into the VPS. Confirm LevelUP is healthy, then list **Induction-only** leftovers.

### A1 — Host / stack health

```bash
lsb_release -a          # Ubuntu 22.04 LTS expected
nginx -v
nginx -V 2>&1 | grep http_v2
node -v                 # prefer v24.x (repo .nvmrc)
pm2 -v
pm2 status              # levelup-api should stay online
sudo ss -tlnp | grep -E ':3000|:3001|:5432|:5433|:8081|:8978'
```

| Port | Owner |
|------|--------|
| **3000** | LevelUP API — leave alone |
| **5432** | LevelUP Postgres — leave alone |
| **3001** | Induction API — will be replaced |
| **5433** | Induction Postgres (Compose) — optional wipe |
| **8081** | Leftover DbGate — stop if present |
| **8978** | CloudBeaver (loopback only, via API `/cloudbeaver`) |

Nginx on this box uses:

```text
/etc/nginx/conf.d/
```

Do **not** put Induction configs in `/etc/nginx/sites-enabled/` unless this machine intentionally uses Ubuntu’s packaged layout.

Firewall:

```bash
sudo ufw status
# Expect OpenSSH, 80/tcp, 443/tcp allowed
```

### A2 — Induction process / files / Nginx / TLS / Docker

```bash
# PM2
pm2 describe induction-api 2>/dev/null || true
pm2 list | grep -E 'induction|levelup' || true

# App tree
ls -la /var/www/html/PGDM2026 2>/dev/null || echo "no PGDM tree"
ls -la /var/www/html/PGDM2026/api/.env* 2>/dev/null || true
ls -la /var/www/html/PGDM2026/api/media 2>/dev/null || true
ls -la /var/www/html/PGDM2026/api/dist/index.js 2>/dev/null || true

# Nginx
ls -la /etc/nginx/conf.d/ | grep -i pgdm || true
sudo nginx -T 2>/dev/null | grep -n 'pgdminduction\|3001' || true

# Certbot
sudo certbot certificates
# Look for: api.pgdminduction.nextgeninnov8.com

# Docker Induction
docker ps -a --filter name=induction
docker volume ls | grep induction || true
```

### A3 — DNS (must stay correct)

```bash
dig +short api.pgdminduction.nextgeninnov8.com
curl -4 -s ifconfig.me; echo
# Dig result must equal this VPS public IPv4
```

Student (`pgdminduction.nextgeninnov8.com`) and admin (`admin.pgdminduction.nextgeninnov8.com`) stay on **Azure SWA** — do not point those A records at this VPS.

Write down what you found (PM2 name, nginx filename, cert line name, whether Docker volume exists, whether you need to keep DB data). That drives Phase B/C/D.

---

# Phase B — Backup (before removing anything)

Create a dated backup directory **outside** the app tree:

```bash
BACKUP_ROOT="/var/backups/pgdm-induction-$(date +%F-%H%M)"
sudo mkdir -p "$BACKUP_ROOT"
sudo chown "$USER":"$USER" "$BACKUP_ROOT"
echo "Backing up to $BACKUP_ROOT"
```

### B1 — Env files and secrets (do not skip)

```bash
mkdir -p "$BACKUP_ROOT/env"
cp -a /var/www/html/PGDM2026/api/.env "$BACKUP_ROOT/env/" 2>/dev/null || true
cp -a /var/www/html/PGDM2026/api/.env.prod "$BACKUP_ROOT/env/" 2>/dev/null || true
cp -a /var/www/html/PGDM2026/.env "$BACKUP_ROOT/env/root.env" 2>/dev/null || true
```

Treat this folder as secret. Do not commit it or leave world-readable copies.

### B2 — Uploaded media

```bash
if [ -d /var/www/html/PGDM2026/api/media ]; then
  tar -C /var/www/html/PGDM2026/api -czf "$BACKUP_ROOT/media.tgz" media
fi
```

### B3 — Nginx site config

```bash
mkdir -p "$BACKUP_ROOT/nginx"
sudo cp -a /etc/nginx/conf.d/api.pgdm.http2.conf "$BACKUP_ROOT/nginx/" 2>/dev/null || true
sudo cp -a /etc/nginx /etc/nginx.backup.$(date +%F)   # full Nginx tree (Certbot also recommends this)
```

### B4 — Postgres dump (keep data) vs skip (fresh empty DB)

**Keep existing Induction data:**

```bash
# If Compose Postgres is running on 5433:
docker exec induction-postgres pg_isready -U induction || true

# Dump (adjust user/db if your old .env used different names)
mkdir -p "$BACKUP_ROOT/db"
docker exec induction-postgres pg_dump -U induction -d induction -Fc \
  > "$BACKUP_ROOT/db/induction.dump" \
  || echo "Dump failed — check container name / credentials before wiping"

# Or with local psql if you used host Postgres instead of Docker:
# pg_dump -h 127.0.0.1 -p 5433 -U induction -d induction -Fc -f "$BACKUP_ROOT/db/induction.dump"
```

**Fresh empty DB for a clean induction:** skip the dump (or still take one “just in case”) and plan to wipe the volume in Phase D.

### B5 — Certbot metadata (listing only; cert files stay under /etc/letsencrypt)

```bash
sudo certbot certificates > "$BACKUP_ROOT/certbot-certificates.txt" 2>&1 || true
ls -la /etc/letsencrypt/live/api.pgdminduction.nextgeninnov8.com/ \
  > "$BACKUP_ROOT/cert-live-listing.txt" 2>&1 || true
```

### B6 — Record PM2 / process snapshot

```bash
pm2 save
cp -a ~/.pm2/dump.pm2 "$BACKUP_ROOT/pm2-dump.pm2" 2>/dev/null || true
pm2 prettylist > "$BACKUP_ROOT/pm2-prettylist.txt" 2>/dev/null || true
```

Confirm backup contents:

```bash
find "$BACKUP_ROOT" -type f | sort
du -sh "$BACKUP_ROOT"
```

---

# Phase C — Stop and remove old Induction runtime

Only remove **Induction** pieces. Leave `levelup-api`, LevelUP Nginx, and LevelUP certs alone.

### C1 — Stop PM2 app

```bash
pm2 stop induction-api 2>/dev/null || true
pm2 delete induction-api 2>/dev/null || true
pm2 save
pm2 status   # levelup-api must still be online
sudo ss -tlnp | grep 3001 || echo "3001 free (good)"
```

If something other than PM2 still holds **3001**, identify and stop **only** that Induction process (do not kill LevelUP’s **3000**).

### C2 — Stop leftover DbGate / Adminer / pgAdmin

```bash
cd /var/www/html/PGDM2026 2>/dev/null || true
docker compose -f docker-compose-dbgate.yml down 2>/dev/null || true
docker rm -f induction-dbgate induction-adminer induction-pgadmin 2>/dev/null || true
sudo ss -tlnp | grep 8081 || echo "8081 free"
```

### C3 — Disable Nginx Induction site (temporary HTTP downtime for this hostname only)

```bash
# Prefer rename over delete so you can compare later
sudo mv /etc/nginx/conf.d/api.pgdm.http2.conf \
  /etc/nginx/conf.d/api.pgdm.http2.conf.disabled.$(date +%F) 2>/dev/null || true

# Remove any stray duplicate Induction server blocks if inventory found them
ls /etc/nginx/conf.d/

sudo nginx -t
sudo systemctl reload nginx
```

LevelUP’s `api.levelup.*` configs must remain enabled.

### C4 — Archive or replace the application tree

**Option 1 — Keep tree, update in place (usual):** leave `/var/www/html/PGDM2026`, then `git fetch` / checkout the production branch (Phase E).

**Option 2 — Full clean tree (recommended when the old tree is messy):**

```bash
sudo mv /var/www/html/PGDM2026 "/var/www/html/PGDM2026.old.$(date +%F-%H%M)"
sudo mkdir -p /var/www/html/PGDM2026
sudo chown -R "$USER":"$USER" /var/www/html/PGDM2026
```

You can delete `PGDM.old.*` later after the new deploy is verified (keep until smoke tests pass).

### C5 — What **not** to remove

- `/var/www/html/LevelUP`
- PM2 process `levelup-api`
- LevelUP Nginx / Let’s Encrypt certs for LevelUP hostnames
- Host Postgres on **5432** (if LevelUP uses it)
- UFW rules for 22/80/443

---

# Phase D — Certificates and database decisions

## D1 — TLS: keep, renew, or delete + reissue

Check current cert:

```bash
sudo certbot certificates
```

| Goal | Action |
|------|--------|
| Cert valid, same hostname, Nginx will be recreated | **Keep** the cert; point the new Nginx SSL block at existing `/etc/letsencrypt/live/api.pgdminduction.nextgeninnov8.com/` |
| Cert expired / broken / wrong paths | **Renew** or **delete + reissue** (below) |
| You want a guaranteed clean Certbot + Nginx rewrite | Delete the Induction cert, install HTTP-only Nginx, then `certbot --nginx` again |

### Renew in place (no delete)

```bash
sudo certbot renew --cert-name api.pgdminduction.nextgeninnov8.com --dry-run
sudo certbot renew --cert-name api.pgdminduction.nextgeninnov8.com
```

Or force renewal when the cert is still “valid” but you need a fresh one:

```bash
sudo certbot renew --cert-name api.pgdminduction.nextgeninnov8.com --force-renewal
```

Respect [Let’s Encrypt rate limits](https://letsencrypt.org/docs/rate-limits/) — do not force-renew repeatedly.

### Delete Induction cert then reissue (clean slate)

Only delete the **Induction** certificate line, never LevelUP’s.

```bash
# List exact certificate names first
sudo certbot certificates

# Delete Induction only (name must match the certbot list)
sudo certbot delete --cert-name api.pgdminduction.nextgeninnov8.com
```

Confirm leftovers:

```bash
sudo ls /etc/letsencrypt/live/ | grep pgdm || echo "no live pgdm cert dir"
sudo ls /etc/letsencrypt/archive/ | grep pgdm || true
sudo ls /etc/letsencrypt/renewal/ | grep pgdm || true
```

You will reissue in **Phase F** after an HTTP-only Nginx server block exists. **Do not** copy the full HTTPS example from the repo until PEMs exist again — `nginx -t` will fail on missing certificate files.

## D2 — Postgres: keep volume vs wipe

| Goal | Action |
|------|--------|
| Keep students / quizzes / data | Leave Docker volume; restore dump only if you wiped by mistake |
| Empty DB matching current migrations | Wipe Induction volume (after backup) |

**Wipe Induction Docker DB (destructive):**

```bash
cd /var/www/html/PGDM2026   # after code is placed, or from old tree if still present
docker compose down
docker volume rm induction-postgres-data 2>/dev/null || true
# If the volume name differs:
docker volume ls | grep induction
```

Do **not** remove LevelUP database volumes or anything on host port **5432**.

---

# Phase E — Place code, env, database, build, PM2

## E1 — DNS still correct

```bash
dig +short api.pgdminduction.nextgeninnov8.com
```

Must equal this VPS public IP before Certbot.

## E2 — Application on disk

```bash
sudo mkdir -p /var/www/html/PGDM2026
sudo chown -R "$USER":"$USER" /var/www/html/PGDM2026
```

Clone or sync **this repository** so these paths exist:

```text
/var/www/html/PGDM2026/api/
/var/www/html/PGDM2026/deploy/
/var/www/html/PGDM2026/docker-compose.yml
```

```bash
cd /var/www/html
# Fresh clone:
git clone <REPO_URL> PGDM
cd /var/www/html/PGDM2026
git checkout <production-branch>
git pull

# Or if tree already exists:
cd /var/www/html/PGDM2026
git fetch --all
git checkout <production-branch>
git pull
```

Confirm commit:

```bash
git rev-parse --short HEAD
git status
```

## E3 — Postgres (Compose on 5433)

From repo root, set strong credentials in a **root** `.env` (see [`.env.prod.example`](.env.prod.example)) — do not commit it:

```bash
cd /var/www/html/PGDM2026
cp .env.prod.example .env
nano .env   # strong POSTGRES_PASSWORD; remember it for DATABASE_URL
# Also set CLOUDBEAVER_ADMIN_USER / CLOUDBEAVER_ADMIN_PASSWORD / CLOUDBEAVER_SERVER_URL
docker compose up -d db
docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml up -d cloudbeaver
docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml ps
docker exec induction-postgres pg_isready -U induction
```

`DATABASE_URL` must use host port **5433**, e.g.:

```text
postgresql://induction:REPLACE_WITH_STRONG_PASSWORD@127.0.0.1:5433/induction?schema=public
```

CloudBeaver is at `https://api.pgdminduction.nextgeninnov8.com/cloudbeaver/`. It is bound to `127.0.0.1:8978` only.

**Auth:** CloudBeaver’s own admin login only (no API Basic Auth). Username / password = root `.env` `CLOUDBEAVER_ADMIN_USER` / `CLOUDBEAVER_ADMIN_PASSWORD` (from [`.env.prod.example`](.env.prod.example)). Those values are applied **once** when volume `induction-cloudbeaver-data` is first created; changing `.env` later does not rotate the password unless you recreate the volume. Do not use `POSTGRES_PASSWORD` on the CloudBeaver login screen.

Set:

```env
CLOUDBEAVER_ADMIN_USER=cbadmin
CLOUDBEAVER_ADMIN_PASSWORD=ReplaceWith1StrongProdPassword
CLOUDBEAVER_SERVER_URL=https://api.pgdminduction.nextgeninnov8.com/cloudbeaver/
```

Must be a single `https://…` URL (trailing slash). If the UI loads but GraphQL fails with `Illegal character in scheme name … https,http://…`, rebuild/restart the API so the CloudBeaver proxy sends one `X-Forwarded-Proto` value (`https`). Do not set `CB_SERVER_URL` / `CLOUDBEAVER_SERVER_URL` to a comma-joined scheme.

## E4 — Production environment file

In production the API loads **`api/.env.prod` first**, then falls back to `api/.env` ([`api/src/config/load-env.ts`](api/src/config/load-env.ts)).

```bash
cd /var/www/html/PGDM2026/api
cp .env.prod.example .env.prod
nano .env.prod
```

You may restore non-secret structure from `$BACKUP_ROOT/env/` but **re-check every value** against the current app (CORS, ports, URLs). Minimum production settings:

```env
NODE_ENV=production
HOST=127.0.0.1
PORT=3001

DATABASE_URL=postgresql://induction:REPLACE_WITH_STRONG_PASSWORD@127.0.0.1:5433/induction?schema=public
JWT_SECRET=REPLACE_WITH_LONG_RANDOM_SECRET_MIN_32_CHARS
JWT_EXPIRES_IN=15m

MEDIA_DIR=./media

CORS_ORIGIN=https://pgdminduction.nextgeninnov8.com,https://admin.pgdminduction.nextgeninnov8.com
CORS_ALLOW_PRIVATE_NETWORK=false
STUDENT_APP_URL=https://pgdminduction.nextgeninnov8.com
ADMIN_APP_URL=https://admin.pgdminduction.nextgeninnov8.com

CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8978
```

Rules:

- Never commit `.env` / `.env.prod`
- `HOST=127.0.0.1` so only Nginx reaches Node
- `PORT=3001` must stay free of LevelUP’s `:3000`
- CORS origins: exact SWA origins (scheme + host, **no** trailing slash)
- If you rotate `JWT_SECRET`, all existing sessions/tokens become invalid (expected on a clean redeploy)

Restore media if needed:

```bash
mkdir -p media/chairman media/questions
# If you backed up media:
# tar -C /var/www/html/PGDM2026/api -xzf "$BACKUP_ROOT/media.tgz"
```

## E5 — Install, migrate, build

```bash
cd /var/www/html/PGDM2026/api
nvm use          # Node 24 per .nvmrc
node -v          # must be v24.x

npm ci
npx prisma migrate deploy
npm run build
test -f dist/index.js && echo "build ok"
```

If you wiped the DB and need seed data (admins, etc.), run the project’s documented seed **only** when that is intentional:

```bash
# Only if you intentionally want seed data on a fresh DB:
# npm run prisma:wipe:seed
```

Local smoke before Nginx (optional):

```bash
NODE_ENV=production node dist/index.js &
sleep 1
curl -sS http://127.0.0.1:3001/health
kill %1
```

Expected JSON includes service `induction-api`.

### Restore a dump (only if you kept data)

```bash
# Example after migrate deploy on an empty DB, or into a wiped volume you recreated:
docker exec -i induction-postgres pg_restore -U induction -d induction --clean --if-exists \
  < "$BACKUP_ROOT/db/induction.dump"
```

Use restore carefully — prefer either “fresh migrate” **or** “restore dump”, not both blindly. If you restore, re-run `npx prisma migrate deploy` afterward so schema matches the current code.

## E6 — Start with PM2

```bash
cd /var/www/html/PGDM2026/api
pm2 start ../deploy/ecosystem.config.cjs
pm2 status
pm2 logs induction-api --lines 50
pm2 save
```

Expect `induction-api` **online** on **3001**. `levelup-api` must remain online on **3000**.

If this VPS already has `pm2 startup` from LevelUP, do **not** re-run it. If PM2 does not survive reboot, follow [PM2 Startup Script](https://pm2.keymetrics.io/docs/usage/startup/) once for the PM2 user.

```bash
sudo ss -tlnp | grep 3001
```

---

# Phase F — Nginx + TLS

**Do not** enable `ssl_certificate` paths until certificates exist (unless you **kept** the old cert in Phase D).

## F1 — HTTP-only server block (required for new Certbot issue)

Create `/etc/nginx/conf.d/api.pgdm.http2.conf` with **only** port 80 first:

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

    location /cloudbeaver/ {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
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
curl -sS -H "Host: api.pgdminduction.nextgeninnov8.com" http://127.0.0.1/health
curl -sS http://api.pgdminduction.nextgeninnov8.com/health
```

Leave LevelUP’s existing config untouched.

## F2 — Obtain or reinstall Let’s Encrypt certificate

If Certbot / plugin missing, install via [Certbot Ubuntu 22.04 + Nginx](https://certbot.eff.org/instructions?ws=nginx&os=ubuntujammy).

```bash
sudo certbot --nginx -d api.pgdminduction.nextgeninnov8.com
sudo certbot certificates
sudo certbot renew --dry-run
```

If something goes wrong: `sudo certbot --nginx rollback` (see Certbot Nginx docs).

**If you kept the old cert** and only need Nginx HTTPS config: skip issue, copy the repo HTTPS example (next step) with existing PEM paths, then `nginx -t` && reload.

## F3 — Align HTTPS config with the repo example

After certificates exist, open `/etc/nginx/conf.d/api.pgdm.http2.conf` and align with [`deploy/nginx/api.pgdm.http2.conf.example`](deploy/nginx/api.pgdm.http2.conf.example):

- `server_name api.pgdminduction.nextgeninnov8.com`
- `proxy_pass http://127.0.0.1:3001` (not `:3000`)
- `X-Forwarded-Proto` / `X-Forwarded-For` / `Host` ([Express behind proxies](https://expressjs.com/en/guide/behind-proxies.html) — required for secure cookies)
- Long timeout on `/api/reports/export` (600s)
- Dedicated `/cloudbeaver/` location with WebSocket `Upgrade` / `Connection` headers (600s timeouts)
- Prefer `http2 on;` on the SSL listen directives

```bash
sudo cp /var/www/html/PGDM2026/deploy/nginx/api.pgdm.http2.conf.example \
  /etc/nginx/conf.d/api.pgdm.http2.conf
# Confirm ssl_certificate paths match certbot live dir
sudo nginx -t
sudo systemctl reload nginx
```

---

# Phase G — Production smoke tests

```bash
curl -sS https://api.pgdminduction.nextgeninnov8.com/health
curl -I --http2 https://api.pgdminduction.nextgeninnov8.com/health
pm2 status
sudo ss -tlnp | grep -E ':3000|:3001'
sudo certbot renew --dry-run
```

Expect HTTP/2 and healthy JSON. Confirm `levelup-api` still online.

From a browser (or curl with `Origin` headers), confirm CORS allows the SWA origins. Full login checks happen after frontends are deployed / already pointing at this API URL.

---

# Ownership / permissions

```bash
sudo chown -R www-data:www-data /var/www/html/PGDM2026
```

If PM2 runs as your deploy user (not `www-data`), ensure that user can read the tree and write `api/media`. Do not lock yourself out of `git pull` — either keep a deploy user that owns the tree, or re-apply ownership after each release.

---

# Ongoing API releases (manual; no GitHub Action for API)

```bash
cd /var/www/html/PGDM2026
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

Prune scripts (`npm run prune:*` in `api/`) are **development only**. They refuse to run when `NODE_ENV=production` and are not part of a live induction reset.

---

# Checklist — clean production API

```
[ ] LevelUP still healthy (pm2 levelup-api, :3000, its Nginx/TLS untouched)
[ ] Inventory done; backup under /var/backups/pgdm-induction-*
[ ] Old induction-api stopped/deleted; :3001 free then reclaimed by new process
[ ] Old Nginx Induction site disabled/replaced; nginx -t clean
[ ] TLS: kept OR deleted+reissued OR renewed; certbot certificates OK
[ ] certbot renew --dry-run OK
[ ] DNS: api.pgdminduction.nextgeninnov8.com → this VPS
[ ] Code at /var/www/html/PGDM2026 on intended commit
[ ] Docker Postgres on 5433 (or equivalent) — not LevelUP DB
[ ] api/.env.prod: HOST=127.0.0.1 PORT=3001 CORS + STUDENT/ADMIN URLs
[ ] npm ci && prisma migrate deploy && npm run build
[ ] pm2 induction-api online; media/ writable
[ ] HTTPS /health 200 over HTTP/2
[ ] CORS / login verified from SWA origins after frontends point here
```

---

# Frontends (out of scope here, required end-to-end)

After the API is live:

1. Student SWA → `https://pgdminduction.nextgeninnov8.com` ([`.github/workflows/azure-swa-student.yml`](.github/workflows/azure-swa-student.yml))
2. Admin SWA → `https://admin.pgdminduction.nextgeninnov8.com` ([`.github/workflows/azure-swa-admin.yml`](.github/workflows/azure-swa-admin.yml))
3. Both bake `VITE_API_URL=https://api.pgdminduction.nextgeninnov8.com`
4. Verify login + refresh cookie from each SWA origin (`SameSite=None; Secure` in production; Nginx must send `X-Forwarded-Proto`)

---

# Quick troubleshooting

| Symptom | Check |
|---------|--------|
| `nginx -t` fails on missing PEM files | Cert not issued yet — HTTP-only block first (F1), then Certbot |
| Certbot challenge fails | DNS not here; port 80 blocked; wrong `server_name`; old conflicting server block |
| Certbot rate limited | Wait / use staging carefully; see [rate limits](https://letsencrypt.org/docs/rate-limits/) |
| 502 Bad Gateway | `pm2 status`; `ss -tlnp \| grep 3001`; `pm2 logs induction-api` |
| API starts then dies | Missing/invalid `.env.prod`; bad `DATABASE_URL`; Postgres not on 5433 |
| CORS errors from SWA | Exact origins in `CORS_ORIGIN`; no trailing slash |
| Cookies not sent from SWA | HTTPS on API; `X-Forwarded-Proto`; `NODE_ENV=production` |
| Port conflict on 3001 | Leftover process; delete old PM2 app; never move LevelUP off 3000 |
| Wrong DB / empty data | Confirm Compose volume vs wipe; restore from `$BACKUP_ROOT/db` if needed |
| Accidental LevelUP impact | Restore LevelUP Nginx from `/etc/nginx.backup.*`; do not reuse Induction steps on LevelUP hosts |

---

# One-page command sequence (after backup)

Use only when Phase B backup is done and you accept Induction downtime.

```bash
# Stop old Induction
pm2 delete induction-api; pm2 save
docker compose -f /var/www/html/PGDM2026/docker-compose-dbgate.yml down 2>/dev/null || true
docker rm -f induction-dbgate 2>/dev/null || true
sudo mv /etc/nginx/conf.d/api.pgdm.http2.conf \
  /etc/nginx/conf.d/api.pgdm.http2.conf.disabled.$(date +%F) 2>/dev/null || true
sudo nginx -t && sudo systemctl reload nginx

# Optional: delete TLS for clean reissue
# sudo certbot delete --cert-name api.pgdminduction.nextgeninnov8.com

# Optional: wipe Induction DB volume (DESTRUCTIVE)
# cd /var/www/html/PGDM2026 && docker compose down && docker volume rm induction-postgres-data

# Fresh / updated code
cd /var/www/html/PGDM2026 && git pull   # or clone into moved-aside tree
cd /var/www/html/PGDM2026 && docker compose up -d db
cd /var/www/html/PGDM2026/api
# write .env.prod from .env.prod.example + secrets
nvm use && npm ci && npx prisma migrate deploy && npm run build
pm2 start ../deploy/ecosystem.config.cjs && pm2 save

# HTTP Nginx → certbot → align HTTPS example → smoke
# (see Phase F and G)
```
