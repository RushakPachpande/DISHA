# ASM PGDM Induction Platform

Standalone induction apps: API, student portal, and admin portal. No shared packages with LevelUP.

## Apps

| App | Path | Dev URL |
|-----|------|---------|
| API | `api/` | http://localhost:3000 |
| Student | `student/` | http://localhost:5173 |
| Admin | `admin/` | http://localhost:5174 |

## Demo credentials

- Admin: `admin@asm.local` / `Admin@123`
- Student: `rahul@asm.local` / `Student@123`

Default seed (`npm run prisma:seed`) is one admin and one unassigned student. For production-like demo data (~70 unique students, 10 groups with distinct scores, released Day 1 + Day 2 quizzes), run `npm run prisma:seed:dummy` from `api/`. Dummy logins: `priya@asm.local`, `amit@asm.local` / `Student@123`.

Campus geofence defaults to Pimpri, Pune (`18.6298, 73.7997`, 150 m). Disable enforcement in Admin → Settings for remote demos.

Chairman videos: put `.mp4` files in `api/media/chairman/` (e.g. `Rahul.mp4`, `generic.mp4`) **or** paste a public https link (Google Drive / OneDrive / YouTube / direct file) in Admin → Chairman. Mapping is first-name based and is applied automatically when a student saves their full name during profile setup. Google Drive links must be set to **Anyone with the link can view**.

## Run locally

Requires Node 24+ and Docker.

```bash
# 1. Database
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

Do not run LevelUP Postgres on port 5432 at the same time.

## Mobile dev testing (attendance)

Camera and location prompts **require HTTPS**. The student Vite server uses HTTPS in development.

1. Start API, student, and admin with `npm run dev`.
2. In the student Vite terminal, copy the **https://** Network URL (for example `https://192.168.x.x:5173`). Do not use `http://`.
3. On your phone (same WiFi), open that URL. Accept the self-signed certificate warning once (Advanced → Proceed).
4. Log in, open Mark attendance, tap **Allow location** (system dialog), then **Start camera** (system dialog).
5. In admin, create a session, open it, and **Activate QR**. Scan that token QR in the student app.
6. For a hall or classroom, use **Present mode** on the projector so the QR fills the screen. The student camera viewfinder is large and requests HD from the rear camera; 15–20 m still depends on projector size, lighting, and the phone’s rear camera — it is not guaranteed on every device.
7. If geofence blocks you remotely, disable location enforcement in Admin → Settings or adjust campus coordinates.

Keep `VITE_API_URL` empty in student and admin `.env.dev` (or `.env`) files so the Vite proxy handles `/api`. If it is set to `http://localhost:3000`, a phone will try to reach itself and assets/API calls will time out.

Windows firewall: allow inbound TCP on ports **3000**, **5173**, and **5174**.

Production already uses HTTPS; `@vitejs/plugin-basic-ssl` is for local/LAN testing only and is not used in `vite build`.

### Env files

| Mode | API (`NODE_ENV`) | Student / Admin (Vite) |
|------|------------------|------------------------|
| Development | `.env.dev`, else `.env` | `.env` then `.env.dev` |
| Production | `.env.prod`, else `.env` | `.env` then `.env.prod` |

Copy `api/.env.example` to `api/.env.dev` for local work. For production, use `api/.env.prod` or `api/.env`. Host / Docker environment variables always win over file values.

Student and admin follow the same names: copy `.env.example` to `.env.dev` locally, and set `VITE_API_URL` in `.env.prod` when the API is on another host.

### Production CORS / host

API on the VPS (`https://api.pgdminduction.nextgeninnov8.com`, port 3001). Student and admin on Azure Static Web Apps. See `deploy/README.md`.

```env
HOST=127.0.0.1
PORT=3001
CORS_ORIGIN=https://pgdminduction.nextgeninnov8.com,https://admin.pgdminduction.nextgeninnov8.com
CORS_ALLOW_PRIVATE_NETWORK=false
STUDENT_APP_URL=https://pgdminduction.nextgeninnov8.com
ADMIN_APP_URL=https://admin.pgdminduction.nextgeninnov8.com
```

## Architecture

The API owns authentication, group capacity, geofence (Haversine), quiz timers, scoring, re-attempts, and leaderboard release. Frontends only render UI and call HTTP APIs.
