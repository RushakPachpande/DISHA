---
name: Rate limit loading
overview: Add Redis (via Docker Compose) for shared API rate limiting and concurrency backpressure, plus a blocking global loading overlay in student and admin that auto-retries 429/503 for up to 30 seconds without exposing rate-limit errors.
todos:
  - id: docker-redis
    content: Add Redis service to docker-compose.yml + docker-compose-disha.yml; document REDIS_URL in api/.env.*.example
    status: completed
  - id: api-redis-limiters
    content: Add ioredis + rate-limit-redis; redis client; tiered limiters + concurrency middleware; wire app.ts
    status: completed
  - id: client-loading-retry
    content: "Student + admin: global loading store, blocking overlay, api() 429/503 retry (30s), mount in App.tsx"
    status: completed
  - id: skip-loading-polls
    content: Mark refresh/poll api() call sites with skipGlobalLoading
    status: completed
  - id: deploy-changes
    content: Append deploy/CHANGES.md for Redis, env, API restart, frontend rebuilds
    status: completed
isProject: false
---

# Stronger Rate Limiting & Global Loading Spinner

## Decisions (from your answers)

- Spinner applies to **both** student and admin.
- **Redis** will be added to Docker Compose and wired into the API (not available today).
- On 429/503: client keeps **"Please wait while we process your request..."** and **auto-retries with backoff for up to 30s**.
- Scope: best **achievable** capacity package — Redis rate limits + concurrency backpressure + client UX. Defer PgBouncer / deep query rewrites / PM2 cluster (attempt sweeper is single-instance).

## Why the old crash happened (and what we fix)

Campus WiFi shares one public IP. In-memory `express-rate-limit` in [`api/src/app.ts`](api/src/app.ts) (600/min per IP) both (a) throttles an entire hall unfairly and (b) does not stop DB/event-loop overload. Pool is already ~30 ([`api/src/lib/prisma.ts`](api/src/lib/prisma.ts)); leaderboard has a 30s TTL cache. Missing pieces: **shared Redis counters**, **per-user fairness**, **in-flight concurrency cap**, and **client retry + blocking spinner**.

```mermaid
sequenceDiagram
  participant UI as StudentOrAdmin
  participant ApiClient as api_ts
  participant Overlay as LoadingOverlay
  participant API as ExpressAPI
  participant Redis as Redis
  participant DB as Postgres

  UI->>ApiClient: mutation_or_request
  ApiClient->>Overlay: incrementRequests
  Overlay-->>UI: block_input_spinner
  loop until_ok_or_30s
    ApiClient->>API: HTTP
    API->>Redis: rate_and_concurrency_check
    alt allowed
      API->>DB: work
      API-->>ApiClient: 2xx
    else overloaded
      API-->>ApiClient: 429_or_503_Retry_After
      ApiClient->>Overlay: keep_spinner
      Note over ApiClient: exponential_backoff
    end
  end
  ApiClient->>Overlay: decrementRequests
```

---

## Part A — Redis in Docker

Add a pinned Redis service to:

- [`docker-compose.yml`](docker-compose.yml) — host `127.0.0.1:6379` (alongside Postgres `5433`)
- [`docker-compose-disha.yml`](docker-compose-disha.yml) — host `127.0.0.1:6380` (avoid clash when both stacks run)

Config pattern (mirror existing Postgres style):

- Image: `redis:7.4-alpine` (pinned, not `:latest`)
- `restart: unless-stopped`, healthcheck (`redis-cli ping`), json-file logging caps
- Bind to localhost only; no password for local Docker (VPS same bind + optional password later via `REDIS_URL`)

Env templates (no real `.env` files):

- Root [`.env.dev.example`](.env.dev.example) / [`.env.prod.example`](.env.prod.example): optional comments only if compose needs vars
- [`api/.env.dev.example`](api/.env.dev.example): `REDIS_URL=redis://127.0.0.1:6379`
- [`api/.env.prod.example`](api/.env.prod.example): `REDIS_URL=redis://127.0.0.1:6379`
- [`api/.env.disha.example`](api/.env.disha.example): `REDIS_URL=redis://127.0.0.1:6380`

Wire `REDIS_URL` in [`api/src/config/env.ts`](api/src/config/env.ts) as **optional** string so API can start without Redis in broken local setups (falls back to memory store + warning log).

---

## Part B — API rate limiting & backpressure

### Dependencies (`api/`)

- Keep/upgrade to current stable **`express-rate-limit`** compatible with **`rate-limit-redis`**
- Add **`ioredis`** + **`rate-limit-redis`**
- Run `npm audit` after install

### New modules

- [`api/src/lib/redis.ts`](api/src/lib/redis.ts) — singleton ioredis from `REDIS_URL`; connect on boot; expose `isRedisReady()`; do not crash the process if Redis is down
- [`api/src/lib/rate-limit.ts`](api/src/lib/rate-limit.ts) — limiter factories using `RedisStore` when ready, else default memory store
- [`api/src/middleware/concurrency-limit.ts`](api/src/middleware/concurrency-limit.ts) — in-process max concurrent requests (default ~80–100, env `API_MAX_CONCURRENT`); when full, respond **503** with `Retry-After: 1` and a **generic** JSON body (e.g. `{ error: "Please wait while we process your request..." }`) — never “rate limit exceeded” wording

### Limiter design (campus-NAT safe)

| Limiter | Key | Window | Intent |
|---------|-----|--------|--------|
| Global `/api` | Prefer decoded JWT `sub`/`role:id` when Bearer present; else IP (`ipKeyGenerator`) | 1 min | Generous per-user (e.g. ~120–180/min); IP fallback high enough for login storms but not infinite |
| Auth (`/api/auth`) | IP | 1 min | Stricter for login/register (~30–60/min); **skip** `POST /refresh` (already skipped) |
| Heavy mutations | Per-user (after auth) on attempts submit, attendance mark, bulk admin writes | shorter / lower | Stop stampeding hot endpoints |

Refactor [`api/src/app.ts`](api/src/app.ts) to use these factories + mount concurrency middleware early on `/api` (after JSON parsing). Keep media stream skip behavior for chairman media GETs.

**Explicitly out of scope this ticket:** server-side request queue that holds connections open for seconds (memory risk under 500 users). Client retry is the chosen wait strategy.

---

## Part C — Client global loading + silent retry

Duplicate small helpers in **both** apps (standalone-apps rule — no shared package):

| Piece | Student | Admin |
|-------|---------|-------|
| Request counter store | `student/src/lib/global-loading.ts` | `admin/src/lib/global-loading.ts` |
| Overlay UI | `student/src/components/global-loading-overlay.tsx` | `admin/src/components/global-loading-overlay.tsx` |
| Wire into `api()` | [`student/src/lib/api.ts`](student/src/lib/api.ts) | [`admin/src/lib/api.ts`](admin/src/lib/api.ts) |
| Mount overlay | [`student/src/App.tsx`](student/src/App.tsx) | [`admin/src/App.tsx`](admin/src/App.tsx) |

### Overlay UX

- Fixed full-screen, high z-index, semi-transparent backdrop, `pointer-events` block all clicks
- Centered existing `Spinner` + exact copy: **Please wait while we process your request...**
- `aria-busy` / `aria-live="polite"`
- Visual style aligned with [`admin/src/components/scope-transition-overlay.tsx`](admin/src/components/scope-transition-overlay.tsx) (card + spinner), but **fixed inset-0** so it covers the whole app including layout chrome

### When the spinner shows

- **Always** for `POST` / `PUT` / `PATCH` / `DELETE` via `api()`
- **Always** while a request is inside the **429/503 retry loop** (any method) — this is the “performance issue” path
- **Opt out** for background traffic: `api(path, { skipGlobalLoading: true })` used for refresh, attendance status polls, and other short interval GETs so the UI is not permanently blocked
- Counter with `finally` so failures never stick the overlay

### Retry behavior (inside `api()`)

- On **429** or **503**: do **not** throw a user-facing “rate limit” toast message from the client layer; keep/increment loading; wait using `Retry-After` header when present, else exponential backoff (e.g. 500ms → 1s → 2s → …)
- Stop after **30s** total wait; then throw a **generic** `ApiError` message (same please-wait phrasing or “Request timed out — please try again”), never “Too many requests”
- Do **not** retry 401/403/4xx validation errors
- Auth refresh path stays excluded from auth-retry loops as today

### React Query

- Update [`student/src/lib/query-client.ts`](student/src/lib/query-client.ts) and [`admin/src/lib/query-client.ts`](admin/src/lib/query-client.ts) so default retries do **not** double-stack aggressively with `api()`’s 30s loop (prefer relying on `api()` for 429/503; keep existing 401 no-retry)

---

## Part D — Deploy / ops

Append [`deploy/CHANGES.md`](deploy/CHANGES.md):

1. Pull code
2. Start/recreate Redis via compose
3. Set `REDIS_URL` (and optional `API_MAX_CONCURRENT`, `PG_POOL_MAX`) on VPS
4. `api/`: `npm ci` + restart API
5. Rebuild student + admin static assets

No Prisma migration.

---

## Achievable capacity extras (included) vs deferred

**Included**

- Redis-backed shared limits
- Per-user keys (fair under NAT)
- Concurrency cap → 503 + client retry
- Existing pool + leaderboard TTL left in place / documented

**Deferred (call out, do not implement now)**

- PgBouncer
- PM2 cluster / multi-instance (sweeper safety)
- Broad query redesign / full server request queue
- Aggressive caching of every admin report

---

## Implementation order

1. Docker Redis + env examples + `REDIS_URL` parsing
2. Redis client + rate-limit factories + concurrency middleware + `app.ts` wiring
3. Student/admin `global-loading` + overlay + `api()` retry/loading hooks + App mount
4. Mark known poll/refresh call sites with `skipGlobalLoading`
5. `deploy/CHANGES.md` + quick smoke (compose up redis, hit `/health`, force 429 path mentally via low test limit only if needed in code review — do not leave ultra-low limits in production config)
