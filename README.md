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

Chairman videos: put `.mp4` files in `api/media/chairman/` (e.g. `Rahul.mp4`, `generic.mp4`). Mapping is first-name based.

## Run locally

Requires Node 24+ and Docker.

```bash
# 1. Database
docker compose up -d db

# 2. API
cd api
copy .env.example .env   # Windows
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

## Architecture

The API owns authentication, group capacity, geofence (Haversine), quiz timers, scoring, re-attempts, and leaderboard release. Frontends only render UI and call HTTP APIs.
