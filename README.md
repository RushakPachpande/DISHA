# ASM PGDM Induction Platform

Standalone induction apps: API, student portal, and admin portal. No shared packages with LevelUP.

## Apps

| App | Path | Dev URL |
|-----|------|---------|
| API | `api/` | http://localhost:3001 |
| Student | `student/` | http://localhost:5173 |
| Admin | `admin/` | http://localhost:5174 |

Runs beside LevelUP on the same machine/VPS: Induction uses API **3001** and Postgres host **5433**; LevelUP keeps **3000** / **5432**.

## Seed

`npm run prisma:seed` (or `npx prisma db seed`) from `api/` runs in an interactive terminal (PowerShell, cmd, bash, zsh, macOS Terminal, etc.). It asks for admin name, email, and password (min 8 characters, confirmed), then wipes the DB and seeds that admin, 10 groups, five specializations, default settings, and a draft Practice Quiz. No students.

Prisma 7 no longer auto-seeds after `migrate` / `migrate reset`, and `migrate` no longer runs `generate` automatically. Use `npm run prisma:seed` (or `npm run db:reset`), and `npm run prisma:generate` / `postinstall` for the client.

Campus geofence defaults to Pimpri, Pune (`18.6298, 73.7997`, 150 m). Disable enforcement in Admin → Settings for remote demos.

Chairman videos: put `.mp4` files in `api/media/chairman/` (e.g. `Rahul.mp4`, `generic.mp4`) **or** paste a public https link (Google Drive / OneDrive / YouTube / direct file) in Admin → Chairman. Mapping is first-name based and is applied automatically when a student saves their full name during profile setup. Google Drive links must be set to **Anyone with the link can view**.

## Run locally

Requires Node 24+ and Docker.

```bash
# Postgres only (default)
docker compose up -d db

# 2. API
cd api
copy .env.example .env.dev   # Windows
npm install
npx prisma migrate dev --name init
npx prisma db seed
npm run dev

# 3. Student (new terminal)
cd student
npm install
npm run dev

# 4. Admin (new terminal)
cd admin
npm install
npm run dev
```

Postgres is published on host **5433** (LevelUP may use **5432** on the same machine).

### Optional DB UI (`/pg-dbmanage`)

Postgres stays in [`docker-compose.yml`](docker-compose.yml). Optional DbGate overlay:

```bash
# DbGate (host 127.0.0.1:8081; use via API path below)
docker compose -f docker-compose.yml -f docker-compose-dbgate.yml up -d

# If you previously used Adminer/pgAdmin:
# docker rm -f induction-adminer induction-pgadmin
```

In `api/.env.dev` (or `.env`), enable the API proxy and Basic Auth (password ≥ 12 characters):

```env
DB_MANAGE_ENABLED=true
DB_MANAGE_BASIC_USER=dbadmin
DB_MANAGE_BASIC_PASSWORD=replace-with-long-secret
DB_MANAGE_UPSTREAM=http://127.0.0.1:8081
DB_MANAGE_STRIP_PREFIX=true
```

Open `http://localhost:3001/pg-dbmanage/` (trailing slash), sign in with Basic Auth, then use the preconfigured **Induction Postgres** connection (or connect to host `db`, port `5432`). Apply/stop commands are in [`docker-compose-dbgate.yml`](docker-compose-dbgate.yml).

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

| Mode | API (`NODE_ENV`) | Student / Admin (Vite) |
|------|------------------|------------------------|
| Development | `.env.dev`, else `.env` | `.env` then `.env.dev` |
| Production | `.env.prod`, else `.env` | `.env` then `.env.prod` |

Copy `api/.env.example` to `api/.env.dev` for local work. For production, use `api/.env.prod` or `api/.env`. Host / Docker environment variables always win over file values.

Student and admin follow the same names: copy `.env.example` to `.env.dev` locally, and set `VITE_API_URL` in `.env.prod` when the API is on another host.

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
