---
name: PGDM Induction Platform
overview: "Build the full ASM PGDM Induction MVP as three independent apps (API, student, admin), reusing LevelUP architecture patterns only by reference. Server owns all business rules: onboarding, geofenced QR attendance, MCQ quizzes with resume/auto-submit, leaderboards, and Excel/CSV reports."
todos:
  - id: phase-0-foundation
    content: Scaffold api/, student/, admin/; Docker Postgres; Prisma schema + auth; update cursor rules for three apps
    status: completed
  - id: phase-1-onboarding
    content: Profile, Chairman video mapping/fallback, group selection with capacity lock and admin override
    status: completed
  - id: phase-2-attendance
    content: Admin QR sessions, student scan + geolocation, server Haversine and duplicate/expiry checks
    status: completed
  - id: phase-3-quiz
    content: Quiz/question admin, attempt lifecycle with resume, progressive save, sweeper auto-submit, re-attempt
    status: completed
  - id: phase-4-leaderboards
    content: Release-after-active-attempts, four boards, RANK() ties, visibility controls
    status: completed
  - id: phase-5-reports-admin
    content: Admin dashboard metrics, password reset, Excel/CSV exports, optional question import
    status: completed
  - id: phase-6-polish-seed
    content: ASM branding, demo seed data, walk demo scripts A–E against acceptance checklist
    status: completed
isProject: false
---

# ASM PGDM Induction Platform — Full MVP Build

## What we are building

A standalone induction platform for ASM (~80 students, 10 groups, capacity 8). Students self-register, complete profile, watch a one-time Chairman video, lock a group, mark daily QR attendance inside a campus geofence, take time-bound MCQ quizzes, and view admin-controlled leaderboards. Admins configure everything without code changes.

This is the **full PRD/BRD/Tech Spec MVP**, not a 5-hour throwaway. The prototype plan’s journey order stays the implementation sequence; reports, image MCQ, re-attempt, and exports are in scope.

**Out of scope (BRD):** push/email/WhatsApp, AI Chairman, badges/certificates, attendance bonus, faculty dashboard, multi-batch, native apps, non-MCQ question types.

## Architecture

Three independent apps. No shared packages, no imports from [reference-apps/LevelUP](reference-apps/LevelUP) (read-only). Do not modify LevelUP.

```text
api/        Express + Prisma  (port 3000)  — all rules, scoring, jobs
student/    Vite + React      (port 5173)  — mobile-first student SPA
admin/      Vite + React      (port 5174)  — responsive admin SPA
```

```mermaid
flowchart LR
  StudentApp[Student SPA] -->|HTTPS JWT| API
  AdminApp[Admin SPA] -->|HTTPS JWT| API
  API --> Prisma
  Prisma --> Postgres[(PostgreSQL Docker)]
  Sweeper[Attempt sweeper 15s] --> API
```

Local stack matches LevelUP: Postgres 16.4 via Docker (`Asia/Kolkata`), Vite proxies `/api` and `/uploads` to the API so HttpOnly refresh cookies work. Empty `VITE_API_URL` in dev.

Update workspace rules that still say `web/` so they cover `student/` + `admin/`, and add port **5174** to the close-terminals checklist.

## Stack (copy LevelUP versions, not code)

- Node ≥ 24, TypeScript, Express 4, Prisma 6, Zod, bcryptjs, helmet, express-rate-limit, exceljs, multer, qrcode
- React 19, Vite 8, React Router 8, TanStack Query 5, Tailwind 4, shadcn/ui (new-york), lucide-react, sonner
- Student QR: in-app scanner (`html5-qrcode`) plus deep-link URL so a native camera scan also works
- Auth: Bearer access JWT in `sessionStorage` + audience-split HttpOnly refresh cookies (`induction_rt_student` / `induction_rt_admin`), DB session rotation. **No TOTP, no multi-school, no master role.**

## Resolved product rules (RAW open questions → confirmed docs)

- Open self-registration; email + phone globally unique; no OTP; no master list
- Phone collected at registration (formatted PRD), not only on profile
- Chairman: pre-generated files mapped by normalized first name; persist resolved filename; generic fallback; admin enable/disable; shown once
- Group required in onboarding before dashboard; student lock; admin override still respects capacity
- One attendance session per day; QR + time window + Haversine geofence (admin lat/lng/radius, typically 50–150 m)
- Quiz types: `single_mcq`, `multiple_mcq`, `image_mcq` only
- Start cutoff ≠ attempt deadline. Student who starts at 11:59 with 15 min duration gets until 12:14
- **Resume on reconnect** (do **not** copy LevelUP’s discard-on-reload). Browser close does not stop the server deadline
- Score / correct-answer / leaderboard visibility are admin toggles
- Leaderboards: daily + overall, individual + group; `RANK()` with equal scores sharing rank; release only after cutoff **and** no active attempts
- Group score = sum of authoritative member scores (no balancing algorithm)
- Exceptional re-attempt: invalidate previous (`isAuthoritative=false`), keep history, new attempt gets full duration even after original cutoff

## Critical differences from LevelUP (do not copy)

| LevelUP | This product |
|---|---|
| Discard incomplete attempt on reload | Resume until `deadlineAt` |
| Linear one-way questions | Navigate questions; save on each change |
| Registration ID, no password | Email + password + unique phone |
| School / grade / subject rounds | Flat daily quiz events |
| TOTP, notifications, AI scoring | Skip |
| Assessment window = hard end | Cutoff is last *start*; duration is per attempt |

## Data model (new Prisma schema in `api/prisma/schema.prisma`)

Core entities from the tech spec, plus:

- `AdminUser` separate from `Student`
- `AuthSession` (refresh rotation, audience)
- `Specialization`, `Group`, `ChairmanVideo`, `SystemSetting`
- `AttendanceSession` (hashed QR token, window, lat/lng/radius) + `AttendanceRecord` `@@unique([studentId, sessionId])`
- `Quiz` (startsAt, startCutoffAt, durationSeconds, shuffle flags, four visibility flags, `status`, `leaderboardReleasedAt`)
- `Question` / `QuestionOption` (images via stored paths)
- `QuizAttempt` (`questionOrder`, `optionOrders` JSON, `deadlineAt`, `isAuthoritative`, `reattemptOf`)
- `StudentResponse` (`selectedOptionIds` JSON)

Constraints that must exist in DB, not only in code: unique email/phone; unique attendance per session; group capacity checked in a transaction (`SELECT … FOR UPDATE` on group row).

## Backend modules (`api/src/modules/`)

Mirror the tech spec: `auth`, `students`, `specializations`, `groups`, `chairman`, `attendance`, `quizzes`, `attempts`, `leaderboards`, `reports`, `admin` (dashboard + settings + password reset).

**Jobs:** in-process sweeper every 15s (LevelUP pattern in [attempt-sweeper.ts](reference-apps/LevelUP/api/src/lib/attempt-sweeper.ts)): auto-submit expired `in_progress` attempts; when a quiz is past cutoff and has no active attempts, set `leaderboardReleasedAt`.

**Scoring:** server-only. Correct = +1, wrong/blank = 0. Multiple-answer: exact option-set match. Never accept client score/timer/rank.

**Media:** serve Chairman videos and question images through authenticated/controlled routes — no directory listing of `personalized-videos/`.

## Student app (mobile-first)

Bottom nav: **Home / Quiz / Leaderboard / Profile**. Attendance is a Home primary action, not a fifth tab.

Onboarding gate (server-driven):

```text
Register → Profile → Chairman video (once) → Group select → Dashboard
```

Incomplete profile or unseen video or unlocked group redirects to the next required step on login.

Quiz UI: sticky server-synced timer (`deadlineAt` + `serverNow` clock offset), progress, copy/paste/context-menu blocked, visibility-change warning. Timer is display-only.

## Admin app (responsive)

Sidebar (desktop) / sheet nav (mobile). Modules: Dashboard, Students, Groups, Specializations, Attendance (live QR screen), Quizzes/Questions, Chairman videos, Leaderboards/visibility, Re-attempt, Reports, Settings (campus geofence, default capacity, chairman toggles).

Reuse LevelUP UX patterns (DataTable, Sheet CRUD, ConfirmDialog, streaming Excel download) by re-implementing in `admin/` — not by importing.

## Branding

ASM Blue + Green on light surfaces; shadcn semantic tokens mapped to brand. Logo is **not in the repo** — use a placeholder until the supplied ASM logo is added under `student/public/` and `admin/public/`. Avoid generic LMS chrome and heavy “game” aesthetics.

## Implementation phases

### Phase 0 — Foundation
- Scaffold `api/`, `student/`, `admin/` with TS, env examples, Vite proxies, Docker Compose Postgres (different volume/db name than LevelUP, e.g. `induction`)
- Prisma schema + first migration + seed: 1 admin, 10 groups, specializations, campus settings, sample chairman mapping
- Auth register/login/logout/me/refresh; student uniqueness; admin login; protected routes
- Update cursor rules for three apps and port 5174

**Exit:** all three apps start; student registers/logs in; admin logs in.

### Phase 1 — Onboarding
- Profile completion; specialization list from API
- First-name video resolve + persist + one-time viewed flag + generic fallback
- Group list with occupancy; transactional capacity; lock; admin override

**Exit:** Day 0 journey works end-to-end.

### Phase 2 — Attendance
- Admin session CRUD, activate/deactivate, unique high-entropy token (store hash), live QR page
- Student scan + Geolocation API; backend Haversine; reject expired/outside/duplicate/no-location
- Dashboard attendance card (Pending / Present / Closed)

**Exit:** inside-radius present; outside/expired/duplicate rejected.

### Phase 3 — Quiz engine
- Admin quiz + questions (single/multiple/image MCQ), shuffle flags, publish, visibility
- Start (cutoff enforced), persist shuffle order, progressive PUT responses, resume GET, submit
- Sweeper auto-submit; admin grant re-attempt
- Client anti-cheat measures (practical, not forensic)

**Exit:** start before cutoff → full duration; reconnect restores; auto-submit at deadline.

### Phase 4 — Leaderboards
- Wait-for-active-attempts release
- Four boards + visibility; competition ranking
- Student dashboard rank chips when enabled

**Exit:** board stays pending while any valid attempt is in progress.

### Phase 5 — Admin completeness + reports
- Dashboard metrics from PRD §18
- Student activate/deactivate + password reset
- Excel + CSV: students, attendance, quiz performance, groups, daily/overall leaderboards
- Optional Excel question import (RAW admin requirement)

### Phase 6 — Polish, seed, demo readiness
- ASM branding, empty/loading/error states
- Demo seed: 10 groups, ~8 students/group, 2–3 quizzes, 5–10 questions, one live attendance session, sample videos/fallback
- Walk the prototype demo scripts (A–E) against the acceptance checklist in [04_PROTOTYPE_PLAN.md](docs/PROTOTYPE PLAN/04_PROTOTYPE_PLAN.md)

Production Azure SWA / VPS / Nginx is **after** local MVP is demoable (post-prototype phase in the docs). Local Docker + Vite is the build target now.

## Seed / demo credentials (document in README)

- Admin: `admin@asm.local` / strong documented password
- A few named students (e.g. Rahul) so Chairman mapping can be shown
- Campus coords set to a known demo point so geofence can be toggled for inside/outside tests

## Explicit non-goals during implementation

- Do not share runtime with LevelUP or BrainPulses
- Do not edit `reference-apps/`
- Do not edit existing Prisma migrations later (append-only)
- Do not start persistent dev servers in Cursor terminals; user runs `npm run dev` externally
- Do not trust the client for score, timer, attendance distance, group capacity, or rank
