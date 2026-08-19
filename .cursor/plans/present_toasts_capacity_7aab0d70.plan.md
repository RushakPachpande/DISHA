---
name: Present toasts capacity
overview: Show scan name popups in the Present mode Chrome window, keep the same QR valid until refresh/deactivate (so a screenshot still works on a projector), allow concurrent admin logins, and reduce API choking under 100+ campus users.
todos:
  - id: display-toasts
    content: Wire scan toasts + large name overlay in Present mode display window; keep QR rotate-only-on-refresh
    status: completed
  - id: admin-multi-login
    content: Stop incrementing admin sessionVersion on login so multiple devices stay signed in
    status: completed
  - id: rate-limits-pool
    content: Raise API rate limits; skip refresh limiter; set pg pool max 30
    status: completed
  - id: status-dashboard
    content: Lighten attendance status poll (roster on demand); 10s chip poll; cache overallIndividual 30s
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for API restart and admin rebuild
    status: completed
isProject: false
---

# Present-mode popups, stable QR, multi-login, capacity

## 1. Scan popups in the Present mode window

Present mode still opens the named Chrome window ([`admin/src/pages/admin/attendance-qr-display.tsx`](admin/src/pages/admin/attendance-qr-display.tsx)). Scan toasts only run on the session page ([`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx) `useAttendanceMarkToasts`), so the second window only ticks the present count.

- Move `useAttendanceMarkToasts` into a shared hook (e.g. [`admin/src/lib/attendance-mark-toasts.ts`](admin/src/lib/attendance-mark-toasts.ts)) and call it from **both** the session page and the display page.
- The display route already sits under the root `Toaster` in [`admin/src/App.tsx`](admin/src/App.tsx), so Sonner toasts will appear in that window.
- In [`admin/src/components/attendance-qr-present.tsx`](admin/src/components/attendance-qr-present.tsx), add a large on-screen name flash (latest scan, ~3s) so names are visible on a second monitor, not only as a corner toast.

QR token behavior is unchanged: activate once, persist in the client store, rotate only on **Refresh QR** or deactivate+activate. A screenshot of that QR stays valid for hosts until those actions.

## 2. Concurrent admin logins

Logging in on a second device bumps `AdminUser.sessionVersion`, and middleware then returns `SESSION_KICKED` for the first device ([`api/src/modules/auth/routes.ts`](api/src/modules/auth/routes.ts) ~220, [`api/src/middleware/auth.ts`](api/src/middleware/auth.ts) ~53).

- On **admin login only**, update `lastLoginAt` and **do not** increment `sessionVersion`. Each device already gets its own `AuthSession` + refresh cookie.
- Keep `sessionVersion` increment + `revokeAdminSessions` on password change and deactivation.
- Do not change student login (still single-session unless you ask later).

## 3. Capacity for 100+ concurrent users

Campus NAT plus chatty polls is exhausting the API. Highest-impact changes, no rewrite:

**Rate limits** in [`api/src/app.ts`](api/src/app.ts): global 180/min and auth 30/min per IP. 100 students logging in on one WiFi hit 429 immediately.

- Raise global `/api` limiter to **600/min**.
- Split auth: login/register stay stricter (**120/min**); **skip limiter on `POST /api/auth/refresh`** (and keep `/health` unscoped as today).

**Postgres pool** in [`api/src/lib/prisma.ts`](api/src/lib/prisma.ts): default `pg` max is 10, `connectionTimeoutMillis` 5s.

- Set `max: 30`, `idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 10_000` (stay under Docker Postgres `max_connections`).
- Document optional `PG_POOL_MAX` in `api/.env.dev.example` / `api/.env.prod.example` only (no real `.env` files).

**Lighter attendance status** — [`attendanceAdminStatus`](api/src/lib/attendance.ts) loads **all students** every 2s, and three admin clients poll it (session page, display window, header chip).

- Hot poll returns session counts + present `recentMarks` only (enough for toasts and the present count).
- Load `absentStudents` / full roster only when the roster dialog is open (`?roster=1` or a dedicated call).
- Header chip interval **10s**; display/session stay **2s** while active.

**Student home storm** — [`GET /api/students/me/dashboard`](api/src/modules/students/routes.ts) calls `overallIndividual()` (all students + all attempts) per request.

- 30s in-memory TTL cache around `overallIndividual()` in [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts); invalidate on score writes if a simple hook already exists, otherwise TTL is enough for event day.

Do **not** enable PM2 cluster (`instances: 1` stays — attempt sweeper is not multi-instance safe).

## 4. Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): API restart (rate limits, pool, status payload, login sessionVersion, cache) + admin rebuild (display toasts/overlay). No Prisma migration.
