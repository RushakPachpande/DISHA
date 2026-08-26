# ASM PGDM Induction Platform

Standalone induction apps: API, student portal, and admin portal. No shared packages with LevelUP.

## Apps

| App | Path | Dev URL |
|-----|------|---------|
| API | `api/` | http://localhost:3001 |
| Student | `student/` | http://localhost:5173 |
| Admin | `admin/` | http://localhost:5174 |

Runs beside LevelUP on the same machine/VPS: Induction uses API **3001** and Postgres host **5433**; LevelUP keeps **3000** / **5432**.

## Clone production data into local Docker

To test against live rows instead of the tiny seed, dump production, copy the `.sql` off the VPS (outside git), and restore into local `induction-postgres`. Step-by-step: [`deploy/CLONE_PROD_TO_DEV.md`](deploy/CLONE_PROD_TO_DEV.md). Do not run `prisma:wipe:seed` after that restore.

## Seed

`npm run prisma:wipe:seed` from `api/` runs in an interactive terminal (PowerShell, cmd, bash, zsh, macOS Terminal, etc.). It asks for admin name, email, and password (min 8 characters, confirmed), then **wipes** the DB and seeds that admin, 10 demo groups, five specializations, default settings, a draft Practice Quiz, and the ghost/test student. Never run this on production.

Additive (non-destructive) scripts — safe to re-run; they only insert missing rows:

| Command | What it adds |
|---|---|
| `npm run prisma:seed:production` | Settings (missing keys), 11 production specializations, Group 1–11, Practice Quiz if absent, ghost student |
| `npm run prisma:seed:specializations` | Production specializations by name |
| `npm run prisma:seed:groups` | Group 1–11 (codes `G01`–`G11`, or `GRP01`–`GRP11` if taken) |
| `npm run prisma:seed:settings` | Missing system setting keys |
| `npm run prisma:seed:quiz` | Practice Quiz + sample MCQs if that name does not exist |
| `npm run prisma:seed:ghost` | Ghost/test student |

Ghost student login comes from API env: `GHOST_STUDENT_EMAIL` and `GHOST_STUDENT_PASSWORD` (phone stays `9999999999`). Both are required in production. Locally they default to `ghost@asm.internal` / `Ghost@1234` if unset. Change the env values and re-run `npm run prisma:seed:ghost` (or `prisma:seed:production`) to rotate credentials without wiping data. The account can use the student app (quiz, attendance, leaderboard) but is excluded from reports, attendance stats/exports, leaderboards, occupancy, and mentor rosters. Admins see it in Students with a **Test** badge.

Prisma 7 no longer auto-seeds after `migrate` / `migrate reset`, and `migrate` no longer runs `generate` automatically. Use `npm run prisma:wipe:seed` (or `npm run db:reset`) only when you intend to wipe, and `npm run prisma:generate` / `postinstall` for the client.

Campus geofence defaults to Pimpri, Pune (`18.6298, 73.7997`, 150 m). Disable enforcement in Admin → Settings for remote demos.

Chairman videos: put `.mp4` files in `api/media/chairman/` (e.g. `Rahul.mp4`, `generic.mp4`) **or** paste a public https link (Google Drive / OneDrive / YouTube / direct file) in Admin → Chairman. Mapping is first-name based and is applied automatically when a student saves their full name during profile setup. Google Drive links must be set to **Anyone with the link can view**.

## Run locally

Requires Node 24+ and Docker.

```bash
# Postgres only (default)
docker compose up -d db

# 2. API
cd api
copy .env.dev.example .env.dev   # Windows (use .env.prod.example → .env.prod for VPS)
npm install
npx prisma migrate dev --name init
npm run prisma:wipe:seed
npm run dev

# 3. Student (new terminal)
cd student
copy .env.dev.example .env.dev   # optional; empty VITE_API_URL is fine
npm install
npm run dev

# 4. Admin (new terminal)
cd admin
copy .env.dev.example .env.dev   # optional; empty VITE_API_URL is fine
npm install
npm run dev
```

Postgres is published on host **5433** (LevelUP may use **5432** on the same machine).

### CloudBeaver (`/cloudbeaver`)

Postgres stays in [`docker-compose.yml`](docker-compose.yml). CloudBeaver overlay:

```bash
# Root .env must exist first (Compose reads CLOUDBEAVER_ADMIN_* from it):
copy .env.dev.example .env   # Windows; or: cp .env.dev.example .env

docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml up -d

# If you previously used DbGate / Adminer / pgAdmin:
# docker rm -f induction-dbgate induction-adminer induction-pgadmin
```

**Auth (local):** CloudBeaver’s own login only — no API Basic Auth, no student/admin JWT.

| | Value |
|---|---|
| URL | `http://localhost:3001/cloudbeaver/` (trailing slash; API must be running) |
| Username | `CLOUDBEAVER_ADMIN_USER` from **repo-root** `.env` (example: `cbadmin`) |
| Password | `CLOUDBEAVER_ADMIN_PASSWORD` from **repo-root** `.env` (example after copying `.env.dev.example`: `DevPassword1Example`) |

Do **not** use Postgres `POSTGRES_PASSWORD` (`induction`) or anything from `api/.env.dev` for this screen. The API only proxies; login lives in CloudBeaver’s volume.

`CB_ADMIN_*` is applied **once**, when the `induction-cloudbeaver-data` volume is first created. Editing `.env` later does not change the password. To see what the running container was started with:

```bash
docker inspect induction-cloudbeaver --format "{{range .Config.Env}}{{println .}}{{end}}" | findstr CB_ADMIN
```

To reset admin to the current root `.env` values (wipes CloudBeaver’s own H2 metadata only — not induction Postgres):

```bash
docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml rm -sf cloudbeaver
docker volume rm induction-cloudbeaver-data
docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml up -d cloudbeaver
```

After login, open the preconfigured **Induction Postgres** connection (host `db`, port `5432`). Apply/stop commands are in [`docker-compose-cloudbeaver.yml`](docker-compose-cloudbeaver.yml).

Production URL: `https://api.pgdminduction.nextgeninnov8.com/cloudbeaver/` (Nginx → API → CloudBeaver on `127.0.0.1:8978`). Use root `.env` from [`.env.prod.example`](.env.prod.example) there.

## Mobile dev testing (attendance)

Camera and location prompts **require HTTPS**. The student Vite server uses HTTPS in development.

1. Start API, student, and admin with `npm run dev`.
2. In the student Vite terminal, copy the **https://** Network URL (for example `https://192.168.x.x:5173`). Do not use `http://`.
3. On your phone (same WiFi), open that URL. Accept the self-signed certificate warning once (Advanced → Proceed).
4. Log in, open Mark attendance, tap **Allow location** (system dialog), then **Start camera** (system dialog).
5. In admin, create a session, open it, and **Activate QR**. Scan that token QR in the student app.
6. For a hall or classroom, use **Present mode** on the projector so the QR fills the screen. The student camera viewfinder is large and requests HD from the rear camera; 15–20 m still depends on projector size, lighting, and the phone’s rear camera — it is not guaranteed on every device.
7. If geofence blocks you remotely, disable location enforcement in Admin → Settings or adjust campus coordinates.

Keep `VITE_API_URL` empty in student and admin `.env.dev` (or `.env`) files so the Vite proxy handles `/api`. If it is set to `http://localhost:3001`, a phone will try to reach itself and assets/API calls will time out.

Windows firewall: allow inbound TCP on ports **3001**, **5173**, **5174**, and **5433** (local Postgres) as needed.

Production already uses HTTPS; `@vitejs/plugin-basic-ssl` is for local/LAN testing only and is not used in `vite build`.

### Env files

| Mode | API (`NODE_ENV`) | Student / Admin (Vite) | Root Docker |
|------|------------------|------------------------|-------------|
| Development | `.env.dev`, else `.env` | `.env` then `.env.dev` | `.env` from `.env.dev.example` |
| Production | `.env.prod`, else `.env` | `.env` then `.env.prod` | `.env` from `.env.prod.example` |

Templates (dummy values only — never commit real secrets):

| App | Dev template | Prod template |
|-----|--------------|---------------|
| API | [`api/.env.dev.example`](api/.env.dev.example) → `.env.dev` | [`api/.env.prod.example`](api/.env.prod.example) → `.env.prod` |
| Student | [`student/.env.dev.example`](student/.env.dev.example) | [`student/.env.prod.example`](student/.env.prod.example) |
| Admin | [`admin/.env.dev.example`](admin/.env.dev.example) | [`admin/.env.prod.example`](admin/.env.prod.example) |
| Root Compose | [`.env.dev.example`](.env.dev.example) → `.env` | [`.env.prod.example`](.env.prod.example) → `.env` |

Host / Docker environment variables always win over file values.

### Production CORS / host

API on the VPS (`https://api.pgdminduction.nextgeninnov8.com`, port 3001). Student and admin on Azure Static Web Apps. VPS API steps: [`VPS_API_DEPLOYMENT.md`](VPS_API_DEPLOYMENT.md). Overview: [`deploy/README.md`](deploy/README.md).

```env
HOST=127.0.0.1
PORT=3001
DATABASE_URL=postgresql://induction:REPLACE_WITH_STRONG_PASSWORD@127.0.0.1:5433/induction?schema=public
CORS_ORIGIN=https://pgdminduction.nextgeninnov8.com,https://admin.pgdminduction.nextgeninnov8.com
CORS_ALLOW_PRIVATE_NETWORK=false
STUDENT_APP_URL=https://pgdminduction.nextgeninnov8.com
ADMIN_APP_URL=https://admin.pgdminduction.nextgeninnov8.com
```

## Architecture

The API owns authentication, group capacity, geofence (Haversine), quiz timers, scoring, re-attempts, and leaderboard release. Frontends only render UI and call HTTP APIs.
