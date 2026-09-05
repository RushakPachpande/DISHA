---
name: realtime-sockets-plan
overview: Add Socket.IO with Redis adapter for real-time updates across student, admin, and API, covering attendance, leaderboards, quiz/assessment/reflection state, and generic cache invalidation.
todos:
  - id: deps
    content: Install socket.io, @socket.io/redis-adapter, and socket.io-client; run audit and builds
    status: completed
  - id: server-bootstrap
    content: Create api/src/socket/index.ts and attach it to the HTTP server in api/src/index.ts
    status: completed
  - id: server-auth-rooms
    content: Implement socket handshake auth (api/src/socket/auth.ts) and room helpers (api/src/socket/rooms.ts)
    status: completed
  - id: server-emitter
    content: Build typed event emitter API (api/src/socket/emitter.ts)
    status: completed
  - id: emit-points
    content: Emit events from attendance, attempt-lifecycle, quizzes, reflections, assessments, daily-score-engine, and auth routes
    status: completed
  - id: client-lib
    content: Create socket client singletons and providers in student/ and admin/
    status: completed
  - id: cache-invalidation
    content: Wire React Query cache invalidation and event-to-query-key mapping on both clients
    status: completed
  - id: ui-updates
    content: Add targeted live listeners to attendance, leaderboard, quiz, and dashboard pages
    status: completed
  - id: proxy-config
    content: Add /socket.io proxy to Vite configs and update env example comments
    status: completed
  - id: deploy-docs
    content: Append deploy/CHANGES.md entry with nginx WebSocket block and SWA proxy note
    status: completed
isProject: false
---

# Real-Time Socket.IO Implementation Plan

## Goal
Add a production-ready Socket.IO layer to the DISHA Induction API so the student and admin React apps receive live updates when server-side data changes. The first phase covers the highest-value real-time flows (attendance, leaderboards, quiz/assessment/reflection state, and cross-device session control) plus a generic cache-invalidation channel for everything else.

## Findings from the codebase scan

- No app-level real-time transport exists today. The only WebSocket upgrade in [`api/src/index.ts`](api/src/index.ts) is the CloudBeaver DB proxy, so Socket.IO can share the same HTTP server without conflict.
- Redis is already wired in [`api/src/lib/redis.ts`](api/src/lib/redis.ts) for rate limiting; it can be reused as the Socket.IO adapter backbone.
- Current client refresh is **polling-only**:
  - Admin: attendance QR/display chip polls every 2s; leaderboards every 15s; dashboard/reports every 30s.
  - Student: leaderboard every 15s; quiz/assessment take pages every 30s; attendance, home, and list pages have no polling.
- The highest-signal mutation points are:
  - Attendance records: [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts) around `validateAndMark`/`validateAndCheckIn` and [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts) admin mark/upsert/delete.
  - Quiz attempts: [`api/src/lib/attempt-lifecycle.ts`](api/src/lib/attempt-lifecycle.ts) `finalizeAttempt` (~line 65) and [`api/src/modules/attempts/routes.ts`](api/src/modules/attempts/routes.ts) submit.
  - Assessments: [`api/src/lib/assessment-lifecycle.ts`](api/src/lib/assessment-lifecycle.ts) `finalizeAssessmentAttempt` (~lines 51–72).
  - Reflections: [`api/src/lib/reflection-grading.ts`](api/src/lib/reflection-grading.ts) and [`api/src/modules/reflections/routes.ts`](api/src/modules/reflections/routes.ts) grade/review.
  - Activities / scores: [`api/src/modules/activities/routes.ts`](api/src/modules/activities/routes.ts) score CRUD/import.
  - Daily scores & leaderboards: [`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts) `scheduleDailyScoreRefresh` (~lines 572–583) and [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts) cache invalidation.
  - Auth sessions: [`api/src/lib/auth-sessions.ts`](api/src/lib/auth-sessions.ts) and [`api/src/modules/auth/routes.ts`](api/src/modules/auth/routes.ts) for `session:kick`.
- There is no `Notification` model in the Prisma schema, so notification events will be transient toasts only.
- Both apps deploy as static SPAs to Azure SWA, so the `/socket.io` path must be reverse-proxied to the API origin in `staticwebapp.config.json`.

## Stack & Dependencies

- **Server:** `socket.io` (latest v4 stable) attached to the existing Express HTTP server.
- **Adapter:** `@socket.io/redis-adapter` using the existing `REDIS_URL` (falls back to in-memory when Redis is unavailable).
- **Clients:** `socket.io-client` in both `student/` and `admin/`.
- **Transport:** WebSocket first, with Socket.IO long-polling fallback so the app still works through Azure SWA / restrictive proxies.

Install commands:

```bash
# api/
npm install socket.io @socket.io/redis-adapter
# student/
npm install socket.io-client
# admin/
npm install socket.io-client
```

After install, run `npm audit` in each app and confirm the build still passes.

## Architecture

```mermaid
flowchart LR
    subgraph Client[Client Apps]
        StudentApp[student App]
        AdminApp[admin App]
    end

    subgraph Transport[Transport]
        SocketIOClientStudent[student/lib/socket.ts]
        SocketIOClientAdmin[admin/lib/socket.ts]
    end

    subgraph Server[API Server]
        HTTPServer[Express HTTP server]
        SocketIOServer[api/src/socket/index.ts]
        AuthMiddleware[api/src/socket/auth.ts]
        RoomManager[api/src/socket/rooms.ts]
        Emitter[api/src/socket/emitter.ts]
    end

    subgraph RedisLayer[Redis Adapter]
        RedisPub[Redis pub client]
        RedisSub[Redis sub client]
    end

    StudentApp --> SocketIOClientStudent
    AdminApp --> SocketIOClientAdmin
    SocketIOClientStudent -->|/socket.io| HTTPServer
    SocketIOClientAdmin -->|/socket.io| HTTPServer
    HTTPServer --> SocketIOServer
    SocketIOServer --> AuthMiddleware
    AuthMiddleware --> RoomManager
    RoomManager --> Emitter
    SocketIOServer --> RedisAdapter
    RedisAdapter --> RedisPub
    RedisAdapter --> RedisSub
```

## Server-Side Implementation

### 1. Bootstrap Socket.IO

Create `api/src/socket/index.ts`:

- Initialize `new Server(httpServer, { path: '/socket.io', cors: { origin: corsOriginCallback, credentials: true } })`.
- Attach the Redis adapter when `REDIS_URL` is available; otherwise use the default in-memory adapter.
- Use the existing `corsOriginCallback` from `api/src/lib/cors-origin.js` so origins stay consistent with the REST API.
- Export the `io` instance and a `getSocketServer()` helper.

Modify `api/src/index.ts`:

- After `app.listen(...)`, call `attachSocketServer(server)` so Socket.IO shares the same HTTP listener on port 3001.
- Keep the existing `cloudBeaverUpgrade` handler on `server.on('upgrade', ...)`. Socket.IO handles its own upgrade path, so this should not conflict.

### 2. Socket Authentication

Create `api/src/socket/auth.ts`:

- Implement a handshake middleware that reads the access token from `socket.handshake.auth.token` or `socket.handshake.headers.authorization`.
- Reuse the same validation logic as `api/src/middleware/auth.ts`: verify the JWT, load the `AuthSession`, confirm it is not revoked/expired, and check `sessionVersion` for the user type.
- If invalid, return `next(new Error('Unauthorized'))`.
- On success, attach a typed `user` object to `socket.data` and join the socket to its default rooms (see next section).

### 3. Room Membership

Create `api/src/socket/rooms.ts`:

- Every socket joins `user:{userId}` for direct messages (session kick, notifications, own data updates).
- Based on the authenticated user, join a course room:
  - Student/mentor: join `course:{courseId}` and `admin:course:{courseId}` for mentors.
  - Admin with `courseId`: join `course:{courseId}` and `admin:course:{courseId}`.
  - Super admin: do not join any course rooms by default; rely on client-driven subscriptions.
- Expose a server-validated `joinCourseRooms(socket, courseIds)` helper that only allows rooms the user may access (super admins can join any; other admins/mentors only their assigned course).
- Implement the same for `session:{sessionId}` rooms (for the attendance QR display and admin roster pages), validating the user has access to the session's course.

### 4. Server Event Emitter API

Create `api/src/socket/emitter.ts`:

Export small, typed functions such as:

- `emitToUser(userId, event, payload)`
- `emitToCourse(courseId, event, payload)`
- `emitToAdminCourse(courseId, event, payload)`
- `emitToSession(sessionId, event, payload)`
- `broadcast(event, payload)` (for truly global events)

Supported events:

- `invalidate` — generic React Query cache invalidation. Payload: `{ tags: string[], ids?: string[] }`.
- `attendance:marked` — a student was marked present/absent. Payload: `{ sessionId, studentId, status, source, presentCount }`.
- `attendance:session:changed` — a session was activated/deactivated/updated. Payload: `{ sessionId, active, courseId }`.
- `attendance:qr:rotated` — the QR token for a session was rotated. Payload: `{ sessionId, qrGeneration }` (admin-only).
- `leaderboard:updated` — daily/overall leaderboard data changed. Payload: `{ courseId, date?, quizId?, kind, period }`.
- `quiz:changed` — quiz published/closed/updated. Payload: `{ quizId, courseId }`.
- `attempt:finalized` — a quiz/assessment attempt was submitted or auto-submitted. Payload: `{ attemptId, quizId?, assessmentId?, studentId, courseId }`.
- `reflection:graded` — a reflection submission was approved/rejected. Payload: `{ submissionId, studentId, courseId, status }`.
- `session:kick` — force the client to re-authenticate. Payload: `{ reason, sessionId? }`.
- `notification:new` — transient toast notification (e.g., "Quiz 2 is now live"). Payload: `{ id, title, body }`.

### 5. Emit from Business-Logic Points

Call the emitter functions after the corresponding Prisma writes succeed:

- [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts)
  - After `validateAndMark` and `validateAndCheckIn` create an `AttendanceRecord`, emit:
    - `attendance:marked` to `session:{sessionId}` and `admin:course:{courseId}` with `{ sessionId, studentId, status, source, presentCount }`.
    - `invalidate` with tag `attendance` to `course:{courseId}`.
  - After `replaceSessionQrToken` / `activateCheckInSession`, emit:
    - `attendance:session:changed` to `course:{courseId}` and `admin:course:{courseId}`.
    - `attendance:qr:rotated` to `admin:course:{courseId}` and `session:{sessionId}` with `{ sessionId, qrGeneration }`.
  - After `deactivateAttendanceSession`, emit `attendance:session:changed` to `course:{courseId}` and `admin:course:{courseId}`.
- [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts)
  - After `POST /admin/:id/activate`, emit `attendance:session:changed` and `attendance:qr:rotated`.
  - After `POST /admin/:id/deactivate`, emit `attendance:session:changed`.
  - After `PUT /admin/:id/records/:studentId` and `DELETE /admin/:id/records/:recordId`, emit `attendance:marked` and `invalidate` tag `attendance`.
  - After `POST /admin` (create) and `PATCH /admin/:id` (update), emit `attendance:session:changed` and `invalidate` tag `attendance`.
- [`api/src/lib/attempt-lifecycle.ts`](api/src/lib/attempt-lifecycle.ts)
  - After `finalizeAttempt` (~line 65), emit `attempt:finalized` to `user:{studentId}` and `course:{courseId}`, plus `leaderboard:updated` and `invalidate` tags `['leaderboards','dashboard']`.
  - Also emit from `expireIfNeeded` when the sweeper auto-finalizes an attempt.
- [`api/src/modules/attempts/routes.ts`](api/src/modules/attempts/routes.ts)
  - After submit/answer paths that call `invalidateOverallIndividualCache`, also emit `attempt:finalized` and `leaderboard:updated`.
- [`api/src/lib/assessment-lifecycle.ts`](api/src/lib/assessment-lifecycle.ts)
  - After `finalizeAssessmentAttempt` (~lines 51–72), emit `attempt:finalized` with `assessmentId` and `leaderboard:updated`.
- [`api/src/modules/reflections/routes.ts`](api/src/modules/reflections/routes.ts) and [`api/src/lib/reflection-grading.ts`](api/src/lib/reflection-grading.ts)
  - After submission, emit `attempt:finalized` to `user:{studentId}` and `invalidate` tag `reflections`.
  - After AI or manual grade/review, emit `reflection:graded` to `user:{studentId}` and `admin:course:{courseId}`, plus `leaderboard:updated` and `invalidate` tags `['reflections','leaderboards','dashboard']`.
- [`api/src/modules/activities/routes.ts`](api/src/modules/activities/routes.ts)
  - After score import/CRUD, emit `leaderboard:updated` and `invalidate` tags `['activities','leaderboards','dashboard']`.
- [`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts)
  - When `scheduleDailyScoreRefresh` completes (or the engine finishes a recomputation), emit `leaderboard:updated` for the affected `courseId` and `date`, plus `invalidate` tags `['leaderboards','dashboard']`.
- [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts)
  - After status changes (publish/close) and quiz create/update/delete, emit `quiz:changed` to `course:{courseId}` and `admin:course:{courseId}`, plus `invalidate` tag `quizzes`.
- [`api/src/modules/auth/routes.ts`](api/src/modules/auth/routes.ts)
  - After logout, sign-out-all, password change, or session revocation, emit `session:kick` to `user:{userId}` with the reason.

## Client-Side Implementation

### 1. Socket Client Libraries

Create `student/src/lib/socket.ts` and `admin/src/lib/socket.ts`:

- Build a singleton `getSocket()` that creates the socket once.
- Connection URL: `import.meta.env.VITE_API_URL || window.location.origin`.
- Path: `/socket.io`.
- `auth` should be a function that returns the latest access token. Use the existing token storage/refresh path (student/admin `lib/auth.tsx`). If needed, export a tiny `getAccessToken()` from `api.ts` for the socket to read the current token.
- Reconnect on auth failure: if the server rejects the handshake, dispatch a global auth failure so the app signs out and reconnects with a fresh token after login.
- Expose `disconnectSocket()` and `isConnected()` helpers.

### 2. Socket Providers

Create `student/src/components/socket-provider.tsx` and `admin/src/components/socket-provider.tsx`:

- Place the provider inside `AuthProvider` but outside `BrowserRouter` in `App.tsx` so it can react to auth state.
- Connect only when the user is authenticated; disconnect on logout.
- For admin, expose `subscribeProgramFilter(courseIds)` and `unsubscribeProgramFilter()` tied to the existing `useProgramFilter` hook so the socket joins/leaves `course:{courseId}` and `admin:course:{courseId}` rooms as the filter changes.
- For attendance-specific pages, expose `subscribeSession(sessionId)` and `unsubscribeSession()`.
- Keep the provider lightweight; UI components use hooks to subscribe to specific events.

### 3. React Query Cache Integration

Create a small `student/src/lib/socket-invalidation.ts` and `admin/src/lib/socket-invalidation.ts`:

- Map incoming `invalidate` tags to TanStack Query key prefixes:
  - `attendance` → `['attendance']`
  - `leaderboards` → `['leaderboards']`
  - `quizzes` → `['quiz']` / `['quizzes']`
  - `attempts` → `['attempt']`
  - `reflections` → `['reflection']`
  - `assessments` → `['assessment']`
  - `dashboard` → `['admin-dash']`
  - `activities` → `['activities']`
  - `notifications` → `['notifications']`
- Use `queryClient.invalidateQueries({ queryKey: [tag] })` for partial-key invalidation. Where existing query keys differ, update the query keys in the relevant pages to match these tags (e.g., `student/src/pages/quiz-list.tsx`, `student/src/pages/leaderboard.tsx`).

### 4. Targeted Page Updates

Create small `useSocketEvent(event, handler)` hooks in `student/src/lib/socket.ts` and `admin/src/lib/socket.ts`, then update the pages below. Each page that currently polls should keep its interval as a fallback until the socket is proven stable, then remove it.

- [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx)
  - On `attendance:session:changed` for the student's course, invalidate `['attendance']` and `['attendance','history']` queries.
  - On `attendance:marked` for the current student, show a `sonner` toast and move the UI to the "present" state.
- [`admin/src/pages/admin/attendance.tsx`](admin/src/pages/admin/attendance.tsx)
  - This page has no polling today; on `attendance:session:changed` invalidate the sessions list (`['attendance-admin']` or equivalent query key).
  - On `attendance:marked` for the viewed session, update the present count and invalidate the roster query.
- [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx), [`attendance-qr-display.tsx`](admin/src/pages/admin/attendance-qr-display.tsx), and [`admin/src/components/live-attendance-qr-chip.tsx`](admin/src/components/live-attendance-qr-chip.tsx)
  - These currently poll every 2s. On `attendance:qr:rotated`, refetch the QR data and increment the displayed generation.
  - On `attendance:marked`, update the live present count overlay without refetching the whole status.
  - Keep the 2s interval only as a fallback when the socket is disconnected.
- [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx) and [`admin/src/pages/admin/leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx) / [`leaderboard-display.tsx`](admin/src/pages/admin/leaderboard-display.tsx)
  - These poll every 15s. On `leaderboard:updated`, invalidate leaderboard queries for the matching `courseId`/`date`/`period`.
  - Reduce the poll interval to a long fallback (e.g., 60s) once the socket is connected.
- [`student/src/pages/quiz-list.tsx`](student/src/pages/quiz-list.tsx) and [`admin/src/pages/admin/quizzes.tsx`](admin/src/pages/admin/quizzes.tsx)
  - On `quiz:changed`, invalidate the quiz list query.
- [`student/src/pages/quiz-take.tsx`](student/src/pages/quiz-take.tsx) and [`student/src/pages/assessment-take.tsx`](student/src/pages/assessment-take.tsx)
  - On `attempt:finalized` for the current attempt, prevent further edits and show a locked UI if the server finalized it from another device.
- [`admin/src/pages/admin/quiz-detail.tsx`](admin/src/pages/admin/quiz-detail.tsx), [`assessment-detail.tsx`](admin/src/pages/admin/assessment-detail.tsx), and [`activity-detail.tsx`](admin/src/pages/admin/activity-detail.tsx)
  - These currently fetch responses once when a tab opens. On `attempt:finalized`, `reflection:graded`, or `leaderboard:updated`, invalidate the detail queries to refresh live progress.
- [`admin/src/pages/admin/dashboard.tsx`](admin/src/pages/admin/dashboard.tsx)
  - Polls every 30s today. On `invalidate` with tag `dashboard`, refetch the dashboard query and the related trend/heatmap queries.
- [`student/src/pages/home.tsx`](student/src/pages/home.tsx) and [`student/src/pages/mentor-home.tsx`](student/src/pages/mentor-home.tsx)
  - The home page loads `GET /api/students/me/dashboard`. On `invalidate` tag `dashboard`, invalidate the dashboard query.
  - On `notification:new`, show a `sonner` toast.

## Vite & Environment Changes

### Dev Proxy

In both `student/vite.config.ts` and `admin/vite.config.ts`:

- Add a `/socket.io` proxy entry pointing to the same `apiProxy` target so the Vite dev server forwards Socket.IO handshakes to the API.
- Keep the existing `agent: new http.Agent({ keepAlive: false })` to avoid Windows proxy stickiness.

### Environment Examples

No new required environment variables. Update comments in:

- `api/.env.dev.example` and `api/.env.prod.example`: note that `REDIS_URL` is now also used for the Socket.IO Redis adapter.
- `student/.env.dev.example` and `admin/.env.dev.example`: keep `VITE_API_URL=`; the empty value means the socket connects to the current Vite dev origin and is proxied correctly.

## Deployment Notes

Append to `deploy/CHANGES.md`:

```markdown
## 2026-09-06 — Add Socket.IO real-time updates

**Apps affected:** api, student, admin

### Steps
1. Pull latest code on VPS: `git pull`
2. In `api/`: `npm ci`
3. In `student/`: `npm ci && npm run build`
4. In `admin/`: `npm ci && npm run build`
5. Update nginx site config to proxy `/socket.io/` to the API with WebSocket upgrade headers:
   ```nginx
   location /socket.io/ {
       proxy_pass http://127.0.0.1:3001;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $remote_addr;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
   }
   ```
6. Test the nginx config: `sudo nginx -t` and reload: `sudo systemctl reload nginx`
7. Restart API service: `pm2 restart api` (or `systemctl restart pgdm-api`)
8. Re-serve student and admin static builds (Azure SWA or nginx root)

### Notes
- Azure SWA: update `student/public/staticwebapp.config.json` and `admin/public/staticwebapp.config.json` to reverse-proxy `/socket.io/*` to the API origin. Example:
  ```json
  {
    "route": "/socket.io/*",
    "rewrite": "https://api.pgdminduction.nextgeninnov8.com/socket.io/{remainder}"
  }
  ```
  If WebSocket is blocked by the SWA runtime, Socket.IO automatically falls back to long-polling.
- CloudBeaver: the existing `server.on('upgrade', cloudBeaverUpgrade)` in [`api/src/index.ts`](api/src/index.ts) only handles `/cloudbeaver`; Socket.IO uses its own upgrade path and will not interfere.
- Redis adapter: confirm `REDIS_URL` is set in production; without it the server falls back to in-memory broadcasting (single-instance only).
- The default Socket.IO path is `/socket.io/`. Keep it consistent across server, client, Vite proxy, nginx, and SWA config.
```

## Testing & Verification

- Add `api/src/tests/socket-auth.test.ts` to assert:
  - A valid JWT handshake joins the correct `user:` and `course:` rooms.
  - A revoked/expired session is rejected.
- Add `api/src/tests/socket-rooms.test.ts` to assert:
  - A student socket joins `user:{studentId}` and `course:{courseId}`.
  - An admin socket joins `user:{adminId}`, `course:{courseId}`, and `admin:course:{courseId}`.
  - A super admin socket can subscribe to multiple courses via `subscribe:filter`.
- Run `npm run test` in `api/`.
- Run `npx tsc --noEmit` in `api/`, `student/`, and `admin/`.
- Run `npm run build` in `student/` and `admin/`.
- Manual browser checks:
  - Admin activates an attendance session → student attendance page shows the session as live without refresh.
  - Student scans QR/checks in → admin attendance page and QR display update the present count within seconds.
  - Admin rotates QR → QR display refreshes automatically.
  - Student submits a quiz → admin quiz-detail page and leaderboard pages update.
  - Admin publishes a quiz → student quiz list updates.
  - Sign out all sessions from another tab → current tab is kicked to login.
  - Block WebSocket in DevTools → confirm Socket.IO falls back to long-polling and live updates still work (with slightly higher latency).

## Files That Will Change

### API
- `api/src/index.ts` — attach Socket.IO server; keep CloudBeaver upgrade handler.
- `api/src/socket/index.ts` — new: server bootstrap and Redis adapter.
- `api/src/socket/auth.ts` — new: handshake auth middleware.
- `api/src/socket/rooms.ts` — new: room membership helpers.
- `api/src/socket/emitter.ts` — new: typed event emitter API.
- `api/src/modules/attendance/routes.ts` — emit attendance session and record events.
- `api/src/lib/attendance.ts` — emit inside `validateAndMark`, `validateAndCheckIn`, `activateCheckInSession`, `replaceSessionQrToken`, `deactivateAttendanceSession`.
- `api/src/lib/attempt-lifecycle.ts` — emit `attempt:finalized` and `leaderboard:updated` after `finalizeAttempt` and `expireIfNeeded`.
- `api/src/modules/attempts/routes.ts` — emit after submit/answer paths that invalidate caches.
- `api/src/lib/assessment-lifecycle.ts` — emit `attempt:finalized` after `finalizeAssessmentAttempt`.
- `api/src/modules/assessments/routes.ts` — emit assessment attempt/grading events.
- `api/src/lib/reflection-grading.ts` — emit `reflection:graded` after AI grading.
- `api/src/modules/reflections/routes.ts` — emit submission and review events.
- `api/src/modules/activities/routes.ts` — emit score-change events.
- `api/src/lib/daily-score-engine.ts` — emit `leaderboard:updated` when a daily-score refresh completes.
- `api/src/lib/leaderboard.ts` — emit `leaderboard:updated` when the overall cache is invalidated.
- `api/src/modules/quizzes/routes.ts` — emit `quiz:changed` on status/create/update/delete.
- `api/src/modules/auth/routes.ts` — emit `session:kick` on logout/sign-out-all/revocation/password change.
- `api/src/lib/auth-sessions.ts` — optional helper to kick a specific session by ID.
- `api/src/lib/api.ts` — optional: export `getAccessToken()` for the socket client.
- `api/src/tests/socket-auth.test.ts` — new: handshake auth tests.
- `api/src/tests/socket-rooms.test.ts` — new: room membership tests.

### Student Client
- `student/src/lib/socket.ts` — new: socket client singleton and `useSocketEvent` hook.
- `student/src/components/socket-provider.tsx` — new: connection provider and global listeners.
- `student/src/lib/socket-invalidation.ts` — new: event-to-query-key mapping.
- `student/src/App.tsx` — wrap with `SocketProvider` inside `AuthProvider`.
- `student/src/pages/attendance.tsx` — live attendance status updates.
- `student/src/pages/attendance-history.tsx` — invalidate history on attendance changes.
- `student/src/pages/leaderboard.tsx` — live leaderboard updates; reduce polling fallback.
- `student/src/pages/quiz-list.tsx` / `quiz-take.tsx` — live quiz and attempt state.
- `student/src/pages/assessment-list.tsx` / `assessment-take.tsx` — live assessment state.
- `student/src/pages/reflection.tsx` / `reflection-take.tsx` — live reflection grading.
- `student/src/pages/home.tsx` / `mentor-home.tsx` — dashboard invalidation and toasts.
- `student/vite.config.ts` — add `/socket.io` proxy.
- `student/public/staticwebapp.config.json` — add `/socket.io/*` reverse-proxy route.

### Admin Client
- `admin/src/lib/socket.ts` — new: socket client singleton and `useSocketEvent` hook.
- `admin/src/components/socket-provider.tsx` — new: provider with program-filter subscriptions.
- `admin/src/lib/socket-invalidation.ts` — new: event-to-query-key mapping.
- `admin/src/App.tsx` — wrap with `SocketProvider` inside `AuthProvider`.
- `admin/src/pages/admin/attendance.tsx` — live session list and roster updates.
- `admin/src/pages/admin/attendance-qr.tsx` / `attendance-qr-display.tsx` — live QR rotation and count; reduce 2s polling.
- `admin/src/components/live-attendance-qr-chip.tsx` — live count via socket.
- `admin/src/pages/admin/leaderboards.tsx` / `leaderboard-display.tsx` — live leaderboard updates; reduce 15s polling.
- `admin/src/pages/admin/dashboard.tsx` — live dashboard refresh; reduce 30s polling.
- `admin/src/pages/admin/quiz-detail.tsx` / `assessment-detail.tsx` / `activity-detail.tsx` — live response/attempt progress.
- `admin/src/pages/admin/quizzes.tsx` — live quiz list changes.
- `admin/src/vite.config.ts` — add `/socket.io` proxy.
- `admin/public/staticwebapp.config.json` — add `/socket.io/*` reverse-proxy route.

### Deployment & Config
- `api/.env.dev.example` and `api/.env.prod.example` — note that `REDIS_URL` also powers the Socket.IO adapter.
- `deploy/CHANGES.md` — new deployment entry with nginx and SWA steps.
- Nginx site config (not tracked) — add the `/socket.io/` WebSocket block.