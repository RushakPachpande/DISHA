# Same-VPS deploy — DISHA (API + Admin + Student)

Host **API**, **Admin**, and **Student** on one Ubuntu LTS VPS beside **BrainPulses** and **n8n**. No Azure SWA.

| Surface | Domain | Runtime |
| --- | --- | --- |
| API | `https://api.disha.nextgeninnov8.com` | PM2 `induction-api` → `127.0.0.1:3001` |
| Admin | `https://admin.disha.nextgeninnov8.com` | Static `/var/www/disha/admin` |
| Student | `https://disha.nextgeninnov8.com` | Static `/var/www/disha/student` |
| Postgres | — | Docker `127.0.0.1:5435` |
| Redis | — | Docker `127.0.0.1:6380` |
| CloudBeaver | via API `/cloudbeaver/` | Docker `127.0.0.1:8979` |

```text
/root/apps/
├── BrainPulses_v2.0/          # leave alone (API :3002)
└── Disha/                     # this repo
    ├── api/                   # PM2 cwd
    ├── admin/ → build → /var/www/disha/admin
    ├── student/ → build → /var/www/disha/student
    └── deploy/
```

```bash
export REPO=/root/apps/Disha
cd "$REPO"
```

Repo files used by this guide:

| File | Role |
| --- | --- |
| [`ecosystem.config.cjs`](./ecosystem.config.cjs) | PM2 — `cwd: /root/apps/Disha/api` |
| [`nginx/api.disha.http2.conf.example`](./nginx/api.disha.http2.conf.example) | API reverse proxy |
| [`nginx/admin.disha.http2.conf.example`](./nginx/admin.disha.http2.conf.example) | Admin SPA |
| [`nginx/student.disha.http2.conf.example`](./nginx/student.disha.http2.conf.example) | Student SPA |
| [`../docker-compose-disha.yml`](../docker-compose-disha.yml) | Postgres + Redis |
| [`../docker-compose-disha-cloudbeaver.yml`](../docker-compose-disha-cloudbeaver.yml) | CloudBeaver on **8979** |

Do **not** stop BrainPulses or n8n. Nginx must use `listen … ssl http2` — **never** `http2 on;` (breaks `nginx -t` and all certbot renewals on this VPS).

---

## Port map

| Owner | Port | Notes |
| --- | --- | --- |
| BrainPulses API | **3002** | Leave alone |
| BrainPulses Postgres / Redis | **5434** / **6381** | Leave alone |
| BrainPulses tools CloudBeaver | **8977** | DISHA uses **8979** instead |
| n8n (typical) | **5678** | Confirm in `/root/n8n` |
| **DISHA** API | **3001** | Must be free |
| **DISHA** Postgres / Redis / CloudBeaver | **5435** / **6380** / **8979** | Must be free |

```bash
ss -lptn | grep -E '3001|5435|6380|8979' || true   # must be empty before first start
ss -lptn | grep -E '3002|5434|6381|5678|8977' || true
cd /root/n8n && docker compose ps
```

---

# Initial setup (once)

Prerequisites: clone at `/root/apps/Disha`, DNS A/AAAA for the three hostnames → this VPS, Node 24+, Docker, nginx, certbot, pm2, rsync.

## 1. Env files

```bash
export REPO=/root/apps/Disha
cd "$REPO"

cp .env.prod.example .env
nano .env
# POSTGRES_* strong password; CLOUDBEAVER_ADMIN_*; 
# CLOUDBEAVER_SERVER_URL=https://api.disha.nextgeninnov8.com/cloudbeaver/

cp api/.env.prod.example api/.env.prod
nano api/.env.prod
# Match POSTGRES_PASSWORD in DATABASE_URL; JWT_SECRET ≥ 32 chars;
# CORS / STUDENT_APP_URL / ADMIN_APP_URL = real SPA HTTPS origins;
# HOST=127.0.0.1 PORT=3001 REDIS_URL=…6380 CLOUDBEAVER_UPSTREAM=…8979

cp admin/.env.prod.example admin/.env.prod
cp student/.env.prod.example student/.env.prod
# Both: VITE_API_URL=https://api.disha.nextgeninnov8.com
```

## 2. Docker (DISHA only)

```bash
cd "$REPO"
npm run db:stack:up

docker ps --filter name=disha-induction
docker exec disha-induction-postgres pg_isready -U disha -d disha_induction
```

## 3. API install, migrate, build

```bash
cd "$REPO/api"
npm ci
export NODE_ENV=production
npx prisma generate
npx prisma migrate deploy
npm run build
```

## 4. PM2

[`ecosystem.config.cjs`](./ecosystem.config.cjs) already sets `cwd: '/root/apps/Disha/api'` and name `induction-api`.

```bash
cd "$REPO/api"
pm2 start ../deploy/ecosystem.config.cjs --env production
pm2 save
pm2 status
curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3001/health || \
  curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3001/api/health || true
```

Confirm BrainPulses processes are still up.

## 5. Build and publish SPAs

```bash
sudo mkdir -p /var/www/disha/admin /var/www/disha/student /var/www/disha/admin.prev /var/www/disha/student.prev
sudo chown -R "$USER":"$USER" /var/www/disha

cd "$REPO/admin" && npm ci && npm run build
cd "$REPO/student" && npm ci && npm run build

rsync -a --delete "$REPO/admin/dist/" /var/www/disha/admin/
rsync -a --delete "$REPO/student/dist/" /var/www/disha/student/
```

## 6. Nginx

```bash
sudo cp "$REPO/deploy/nginx/api.disha.http2.conf.example" \
  /etc/nginx/conf.d/api.disha.http2.conf
sudo cp "$REPO/deploy/nginx/admin.disha.http2.conf.example" \
  /etc/nginx/conf.d/admin.disha.http2.conf
sudo cp "$REPO/deploy/nginx/student.disha.http2.conf.example" \
  /etc/nginx/conf.d/student.disha.http2.conf
```

**If Let’s Encrypt certs do not exist yet**, `nginx -t` fails on missing `ssl_certificate` paths. Use this bootstrap:

1. In each of the three conf files, **comment out the entire HTTPS `server { … }` block** (keep only the `listen 80` server).
2. In those HTTP servers, **stop redirecting** to HTTPS and serve/proxy on port 80 instead:
   - API: replace `return 301 …` with the same `location` proxies as the HTTPS block (to `:3001`).
   - Admin / student: `root` + `try_files` as in the HTTPS block.
3. `sudo nginx -t && sudo systemctl reload nginx`

**If you already have broken configs with `http2 on;`**, remove that line and use `listen 443 ssl http2;` / `listen [::]:443 ssl http2;` before any certbot or reload.

Leave BrainPulses / n8n nginx files untouched.

## 7. TLS

```bash
sudo certbot --nginx \
  -d api.disha.nextgeninnov8.com \
  -d admin.disha.nextgeninnov8.com \
  -d disha.nextgeninnov8.com

# Prefer re-copying full HTTPS examples now that certs exist:
sudo cp "$REPO/deploy/nginx/api.disha.http2.conf.example" \
  /etc/nginx/conf.d/api.disha.http2.conf
sudo cp "$REPO/deploy/nginx/admin.disha.http2.conf.example" \
  /etc/nginx/conf.d/admin.disha.http2.conf
sudo cp "$REPO/deploy/nginx/student.disha.http2.conf.example" \
  /etc/nginx/conf.d/student.disha.http2.conf

sudo nginx -t && sudo systemctl reload nginx
sudo certbot renew --dry-run
```

After certbot edits, confirm: no `http2 on;`, API still proxies `:3001`, `/socket.io/` and `/cloudbeaver/` present, SPA `try_files` intact.

## 8. Smoke

```bash
curl -fsS https://api.disha.nextgeninnov8.com/health || \
  curl -fsS https://api.disha.nextgeninnov8.com/api/health
curl -sI --http2 https://admin.disha.nextgeninnov8.com | head -n 5
curl -sI --http2 https://disha.nextgeninnov8.com | head -n 5
pm2 status
docker ps --filter name=disha-induction
```

Browser: admin + student login against the live API.

---

# Update setup (each new deploy / git pull)

Does **not** change Docker, nginx, certbot, BrainPulses, or n8n. Re-copy nginx only if the example files changed and you intend to pick up those edits.

```bash
export REPO=/root/apps/Disha
cd "$REPO"
git pull --ff-only

# --- API ---
cd "$REPO/api"
npm ci
export NODE_ENV=production
npx prisma migrate deploy
npm run build
pm2 startOrReload ../deploy/ecosystem.config.cjs --env production
# equivalent: pm2 restart induction-api

# --- Admin + Student ---
cd "$REPO/admin" && npm ci && npm run build
cd "$REPO/student" && npm ci && npm run build

rsync -a --delete /var/www/disha/admin/ /var/www/disha/admin.prev/
rsync -a --delete /var/www/disha/student/ /var/www/disha/student.prev/
rsync -a --delete "$REPO/admin/dist/" /var/www/disha/admin/
rsync -a --delete "$REPO/student/dist/" /var/www/disha/student/

# --- Smoke ---
curl -fsS https://api.disha.nextgeninnov8.com/health || \
  curl -fsS https://api.disha.nextgeninnov8.com/api/health
pm2 status
```

If you changed `admin/.env.prod` or `student/.env.prod`, the rebuild above is required so `VITE_*` is rebaked.

If `deploy/nginx/*.example` changed and you want those nginx updates:

```bash
sudo cp "$REPO/deploy/nginx/api.disha.http2.conf.example" /etc/nginx/conf.d/api.disha.http2.conf
sudo cp "$REPO/deploy/nginx/admin.disha.http2.conf.example" /etc/nginx/conf.d/admin.disha.http2.conf
sudo cp "$REPO/deploy/nginx/student.disha.http2.conf.example" /etc/nginx/conf.d/student.disha.http2.conf
# Re-apply any local certbot-only tweaks if needed
sudo nginx -t && sudo systemctl reload nginx
```

---

## Rollback

| Layer | How |
| --- | --- |
| SPA | `rsync -a --delete /var/www/disha/admin.prev/ /var/www/disha/admin/` (same for `student`) |
| API | `git checkout <prev>` → Update setup from migrate/build/pm2 onward |
| DB | Migrate **forward** only |

Keep `api/media` across rollbacks.

---

## Checklist

- [ ] `induction-api` on **:3001**; BrainPulses still on **:3002**
- [ ] Postgres **5435**, Redis **6380**, CloudBeaver **8979**
- [ ] `api/.env.prod` CORS + app URLs match SPA origins
- [ ] SPA builds use `VITE_API_URL=https://api.disha.nextgeninnov8.com`
- [ ] Nginx: three DISHA confs; `listen … ssl http2`; no `http2 on;`
- [ ] `certbot renew --dry-run` passes (BrainPulses / n8n renewals too)
- [ ] Admin + student login work over HTTPS

---

## Ops

- Logs: `pm2 logs induction-api`
- Backups: `pg_dump` from `disha-induction-postgres`; back up `api/media`
- Optional systemd fallback: [`induction-api.service.example`](./induction-api.service.example) (paths already `/root/apps/Disha/api`)
- Legacy SWA cutover docs: [`DISHA_PRODUCTION_DEPLOY.md`](./DISHA_PRODUCTION_DEPLOY.md) — not used for this topology

---

## Out of scope

- Azure SWA / GitHub SWA workflows
- Stopping or changing BrainPulses / n8n
- Shared packages across `api` / `admin` / `student`
