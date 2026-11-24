# Same-VPS deploy — DISHA (API + Admin + Student)

Host **API**, **Admin**, and **Student** on one Ubuntu LTS VPS that already runs **BrainPulses** and **n8n**. No Azure SWA in this guide.

| Surface | Domain (replace with yours) | Runtime |
| --- | --- | --- |
| API | `https://api.disha.nextgeninnov8.com` | PM2 → `127.0.0.1:3001`, nginx HTTPS / HTTP/2 |
| Admin | `https://admin.disha.nextgeninnov8.com` | Static files in `/var/www/disha/admin` |
| Student | `https://disha.nextgeninnov8.com` | Static files in `/var/www/disha/student` |
| Postgres | — | Docker Compose `127.0.0.1:5435` |
| Redis | — | Docker Compose `127.0.0.1:6380` |
| CloudBeaver | via API `/cloudbeaver/` | Docker Compose `127.0.0.1:8979` (see port note below) |

**VPS layout under `/root/apps/`** (sibling repos; each repo has its own apps inside):

```text
/root/apps/
├── BrainPulses_v2.0/     # existing — leave alone
│   ├── api/
│   ├── admin/
│   └── …
└── Disha/                # this repo (clone root)
    ├── api/              # PM2 cwd — induction-api
    ├── admin/            # build → /var/www/disha/admin
    ├── student/          # build → /var/www/disha/student
    ├── deploy/
    └── …
```

**Repo clone path:** `/root/apps/Disha` (contains `api/`, `admin/`, `student/`, `deploy/`).

```bash
export REPO=/root/apps/Disha
cd "$REPO"
```

API runs **from the clone** (`$REPO/api`). Frontends are **built in the clone**, then published to `/var/www/disha/{admin,student}`.

Do **not** stop or reconfigure BrainPulses (`/root/apps/BrainPulses_v2.0`) or n8n (`/root/n8n`) for this procedure.

Related (different topologies): [`DISHA_PRODUCTION_DEPLOY.md`](./DISHA_PRODUCTION_DEPLOY.md) (cutover + Azure SWA), [`README.md`](./README.md) (API-only + SWA overview).

---

## Architecture

```text
Internet
  │
  ├─ admin.disha.nextgeninnov8.com ──nginx──► /var/www/disha/admin
  ├─ disha.nextgeninnov8.com       ──nginx──► /var/www/disha/student
  └─ api.disha.nextgeninnov8.com   ──nginx──► 127.0.0.1:3001 (pm2 induction-api)
                                              │
                         ┌────────────────────┼────────────────────┐
                         ▼                    ▼                    ▼
              Postgres :5435 (docker)  Redis :6380 (docker)  CloudBeaver :8979
```

- API loads `api/.env.prod` when `NODE_ENV=production`.
- SPA `VITE_*` values are baked at **build** time from `admin/.env.prod` and `student/.env.prod`.
- Never delete `api/media` (or `api/uploads` if present) on redeploy.
- Socket.IO path is `/socket.io` — nginx must proxy WebSocket upgrade (see API nginx example).

---

## Port conflict map (this VPS)

Confirm these are **already in use** (leave them alone) vs **DISHA-owned** (must be free before start):

| Owner | Service | Host port | Notes |
| --- | --- | --- | --- |
| BrainPulses | API (pm2) | **3002** | Do not reuse |
| BrainPulses | Postgres | **5434** | Do not reuse |
| BrainPulses | Redis | **6381** | Do not reuse |
| BrainPulses tools (optional) | CloudBeaver | **8977** | Conflicts with default DISHA compose mapping — see below |
| BrainPulses tools (optional) | RedisInsight | **5540** | Leave alone |
| n8n (`/root/n8n/`) | Web UI (typical) | **5678** | Confirm with `docker compose ps` in `/root/n8n` |
| n8n | Other published ports | varies | Inspect compose; do not bind DISHA onto them |
| **DISHA** | API (pm2 `induction-api`) | **3001** | Must be free |
| **DISHA** | Postgres `disha-induction-postgres` | **5435** | Must be free |
| **DISHA** | Redis `disha-induction-redis` | **6380** | Must be free |
| **DISHA** | CloudBeaver | **8979** | Prefer **8979** on this shared VPS (see note) |

Public **80 / 443** are shared via nginx `server_name` — no conflict if hostnames differ.

### CloudBeaver host port (important)

Repo file [`docker-compose-disha-cloudbeaver.yml`](../docker-compose-disha-cloudbeaver.yml) may map host **`8977`**. On this VPS that often collides with BrainPulses tools CloudBeaver.

**Before** `db:stack:up` on the shared VPS:

1. Check: `ss -lptn | grep -E '8977|8979' || true`
2. If `8977` is taken, change the CloudBeaver host mapping to **`127.0.0.1:8979:8978`** in `docker-compose-disha-cloudbeaver.yml` (or an override compose file), then set:

```env
CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8979
```

in `api/.env.prod`. Keep [`api/.env.prod.example`](../api/.env.prod.example) / docs aligned with whatever host port you actually publish.

### Pre-flight port check

```bash
# Occupied by others (expect hits; do not free them for DISHA)
ss -lptn | grep -E '3002|5434|6381|5678|8977|5540' || true

# Must be free for DISHA
ss -lptn | grep -E '3001|5435|6380|8979' || true

# n8n published ports
cd /root/n8n && docker compose ps
```

If **3001 / 5435 / 6380 / 8979** show a listener, resolve the conflict **without** stopping BrainPulses or n8n unless you intend to.

---

## Prerequisites

- [ ] SSH on VPS; clone at `$REPO` with `api/`, `admin/`, `student/`
- [ ] DNS A/AAAA for API + admin + student hostnames → this VPS (before certbot)
- [ ] Node **24+**, Docker + Compose, nginx, certbot, pm2, rsync already available (BrainPulses install is fine)
- [ ] Ports **3001 / 5435 / 6380 / 8979** free
- [ ] Strong secrets ready (DB, JWT, CloudBeaver, CORS origins)
- [ ] UFW already allows **22 / 80 / 443** (tcp; UDP 443 optional for HTTP/3)

```bash
export REPO=/root/apps/Disha
cd "$REPO"
git status
node -v    # >= 24
pm2 -v
docker compose version
nginx -v
```

---

## One-time bootstrap

### 1. Env files

**Repo root** (Compose + CloudBeaver):

```bash
cd "$REPO"
cp .env.prod.example .env
nano .env
```

Set at least:

- `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` (defaults: `disha` / strong password / `disha_induction`)
- `CLOUDBEAVER_ADMIN_USER` / `CLOUDBEAVER_ADMIN_PASSWORD`
- `CLOUDBEAVER_SERVER_URL=https://api.disha.nextgeninnov8.com/cloudbeaver/`

**API:**

```bash
cp api/.env.prod.example api/.env.prod
nano api/.env.prod
```

Set at least:

```env
NODE_ENV=production
HOST=127.0.0.1
PORT=3001
DATABASE_URL=postgresql://disha:YOUR_STRONG_PASSWORD@127.0.0.1:5435/disha_induction?schema=public
REDIS_URL=redis://127.0.0.1:6380
JWT_SECRET=ReplaceWithLongRandomSecretMin32CharsExample
CORS_ORIGIN=https://disha.nextgeninnov8.com,https://admin.disha.nextgeninnov8.com
STUDENT_APP_URL=https://disha.nextgeninnov8.com
ADMIN_APP_URL=https://admin.disha.nextgeninnov8.com
CORS_ALLOW_PRIVATE_NETWORK=false
CLOUDBEAVER_UPSTREAM=http://127.0.0.1:8979
```

Password in `DATABASE_URL` must match root `.env` `POSTGRES_PASSWORD`.

**Admin SPA:**

```bash
cp admin/.env.prod.example admin/.env.prod
nano admin/.env.prod
```

```env
VITE_API_URL=https://api.disha.nextgeninnov8.com
```

**Student SPA:**

```bash
cp student/.env.prod.example student/.env.prod
nano student/.env.prod
```

```env
VITE_API_URL=https://api.disha.nextgeninnov8.com
```

Never commit real `.env` / `.env.prod` files.

### 2. Start DISHA Docker only

```bash
cd "$REPO"
# Remap CloudBeaver to 8979 first if 8977 is taken (see port note above)
npm run db:stack:up

docker ps --filter name=disha-induction
docker exec disha-induction-postgres pg_isready -U disha -d disha_induction
```

Do **not** run `docker compose down` from BrainPulses or `/root/n8n`.

### 3. Install API, migrate, build

```bash
cd "$REPO/api"
npm ci
export NODE_ENV=production
npx prisma generate
npx prisma migrate deploy
npx prisma migrate status
npm run build
```

### 4. Point PM2 at this clone and start API

[`deploy/ecosystem.config.cjs`](./ecosystem.config.cjs) may still list an old `cwd` (e.g. `/var/www/html/PGDM2026/api`). Edit it once on the VPS (or in git) so:

```js
cwd: '/root/apps/Disha/api',
```

Process name stays `induction-api` (must not collide with `brainpulses-api` / `brainpulses-worker`).

```bash
cd "$REPO/api"
export NODE_ENV=production
pm2 start ../deploy/ecosystem.config.cjs
# later updates:
# pm2 restart induction-api
# or: pm2 startOrReload ../deploy/ecosystem.config.cjs --env production

pm2 save
pm2 status
curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3001/health || \
  curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3001/api/health || true
```

Confirm BrainPulses PM2 apps are still online (`pm2 status`).

### 5. Build and publish frontends

```bash
sudo mkdir -p /var/www/disha/admin /var/www/disha/student
sudo chown -R "$USER":"$USER" /var/www/disha

cd "$REPO/admin"
npm ci
npm run build

cd "$REPO/student"
npm ci
npm run build

# Keep previous publish for rollback
rsync -a --delete /var/www/disha/admin/ /var/www/disha/admin.prev/ 2>/dev/null || true
rsync -a --delete /var/www/disha/student/ /var/www/disha/student.prev/ 2>/dev/null || true

rsync -a --delete "$REPO/admin/dist/" /var/www/disha/admin/
rsync -a --delete "$REPO/student/dist/" /var/www/disha/student/
```

### 6. Nginx — API + SPAs

Install API config from the repo example, then add SPA server blocks.

```bash
sudo cp "$REPO/deploy/nginx/api.pgdm.http2.conf.example" \
  /etc/nginx/conf.d/api.disha.http2.conf
sudo nano /etc/nginx/conf.d/api.disha.http2.conf
# Set server_name + ssl_certificate paths to your API hostname
# Keep proxy_pass http://127.0.0.1:3001
# Keep /socket.io/ and /cloudbeaver/ locations
```

Example **admin** SPA (`/etc/nginx/conf.d/admin.disha.http2.conf`):

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name admin.disha.nextgeninnov8.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name admin.disha.nextgeninnov8.com;

    ssl_certificate     /etc/letsencrypt/live/admin.disha.nextgeninnov8.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/admin.disha.nextgeninnov8.com/privkey.pem;

    root /var/www/disha/admin;
    index index.html;

    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

Example **student** SPA (`/etc/nginx/conf.d/student.disha.http2.conf`): same as admin with `server_name disha.nextgeninnov8.com` and `root /var/www/disha/student`.

Leave existing BrainPulses and any n8n nginx server blocks unchanged.

### 7. TLS

After DNS resolves:

```bash
sudo certbot --nginx \
  -d api.disha.nextgeninnov8.com \
  -d admin.disha.nextgeninnov8.com \
  -d disha.nextgeninnov8.com

sudo nginx -t
sudo systemctl reload nginx
sudo certbot renew --dry-run
```

If certbot rewrites configs, keep `http2 on`, API upstream `:3001`, `/socket.io/` upgrade headers, and SPA `try_files`.

### 8. Smoke checks

```bash
curl -fsS https://api.disha.nextgeninnov8.com/health || \
  curl -fsS https://api.disha.nextgeninnov8.com/api/health

curl -sI --http2 https://api.disha.nextgeninnov8.com/health | head -n 5
curl -sI --http2 https://admin.disha.nextgeninnov8.com | head -n 5
curl -sI --http2 https://disha.nextgeninnov8.com | head -n 5

pm2 status   # induction-api + brainpulses-* still up
docker ps --filter name=disha-induction
cd /root/n8n && docker compose ps
```

Browser: admin login + student login; Network → API calls to your API host; Socket.IO connects if used on the page.

---

## Update / redeploy

```bash
export REPO=/root/apps/Disha
cd "$REPO"
git pull --ff-only

# API
cd "$REPO/api"
npm ci
export NODE_ENV=production
npx prisma migrate deploy
npm run build
pm2 restart induction-api
# or: pm2 startOrReload ../deploy/ecosystem.config.cjs --env production

# SPAs
cd "$REPO/admin" && npm ci && npm run build
cd "$REPO/student" && npm ci && npm run build

rsync -a --delete /var/www/disha/admin/ /var/www/disha/admin.prev/
rsync -a --delete /var/www/disha/student/ /var/www/disha/student.prev/
rsync -a --delete "$REPO/admin/dist/" /var/www/disha/admin/
rsync -a --delete "$REPO/student/dist/" /var/www/disha/student/

curl -fsS https://api.disha.nextgeninnov8.com/health || true
```

Does **not** change Docker, nginx, certbot, BrainPulses, or n8n. After changing SPA `.env.prod`, rebuild + rsync so baked `VITE_*` update.

---

## Rollback

| Layer | How |
| --- | --- |
| SPA | `rsync -a --delete /var/www/disha/admin.prev/ /var/www/disha/admin/` (same for `student`) |
| API code | `git checkout <previous-ref>` → rebuild → `pm2 restart induction-api` |
| Database | Migrate **forward** only. Do not rewrite applied Prisma migrations on production |

Media under `api/media` stays across rollbacks unless you restore a backup.

---

## Production env checklist

**Root `.env`:** strong `POSTGRES_PASSWORD`, CloudBeaver admin password, `CLOUDBEAVER_SERVER_URL`.

**`api/.env.prod`:** `HOST=127.0.0.1`, `PORT=3001`, DB `:5435`, Redis `:6380`, `JWT_SECRET` ≥ 32 chars, CORS + app URLs = real HTTPS SPA origins, `CLOUDBEAVER_UPSTREAM` = actual CloudBeaver host port.

**`admin/.env.prod` / `student/.env.prod`:** `VITE_API_URL=https://api.disha.nextgeninnov8.com`.

**PM2:** `cwd` = `$REPO/api`; name `induction-api`; always production so `.env.prod` loads.

**Nginx:** three `server_name`s; API proxies `:3001` including `/socket.io/` and `/cloudbeaver/`.

---

## Ops notes

- **Logs:** `pm2 logs induction-api`. Do not rotate or truncate BrainPulses log paths by mistake.
- **Pools:** API Postgres pool (`PG_POOL_MAX` / defaults) is separate from BrainPulses. Stay under the host Postgres/container limits.
- **Backups:** `pg_dump` from `disha-induction-postgres`; back up `api/media`. Do not dump/restore into BrainPulses or n8n databases.
- **n8n:** manage only from `/root/n8n`. Never point DISHA `DATABASE_URL` / `REDIS_URL` at n8n containers.
- **BrainPulses:** API stays on **3002**; DISHA on **3001**. Wrong upstream in nginx is the usual break.
- **Data import from legacy:** if you still need legacy → DISHA copy, follow [`DISHA_PRODUCTION_DEPLOY.md`](./DISHA_PRODUCTION_DEPLOY.md) import steps — adjust paths to `$REPO`. Skip Azure SWA flip; publish SPAs as in this doc instead.

---

## Out of scope

- Azure Static Web Apps / GitHub SWA workflows
- Stopping, migrating, or upgrading BrainPulses or n8n
- Changing BrainPulses ports (3002 / 5434 / 6381)
- Shared monorepo packages between Induction apps
