---
name: Fix Attendance QR Mobile
overview: "Server-authoritative attendance for separately hosted admin/student apps: dynamic admin session creation (quiz-style date/time), permission-gated in-app QR scan on mobile, strict server validation (geo, window, duplicates), and live present-count monitoring. Only successful server-validated marks create records with scannedAt timestamp; all others are absent."
todos:
  - id: api-server-authority
    content: "API: STUDENT_APP_URL QR generation, IST session bounds, create validation (startsAt<endsAt), strict validate-and-mark rules, structured error codes"
    status: completed
  - id: admin-dynamic-create
    content: "Revamp admin attendance.tsx: quiz-style Create Session dialog (name, date, start/end TimePickers), session list, link to live monitor"
    status: completed
  - id: admin-live-monitor
    content: "Revamp attendance-qr.tsx: activate QR, present count polling, present mode; survives page refresh via server state"
    status: completed
  - id: student-permissions-scan
    content: "Revamp student attendance.tsx: gate on camera+location permissions, in-app scan lifecycle, validating state, failure dialog with re-attempt"
    status: completed
  - id: env-docs
    content: Update api/.env.example with STUDENT_APP_URL and attendance tuning vars
    status: completed
  - id: manual-mobile-test
    content: "Verify mobile Chrome + Safari: permission gate, scan, server rejections, duplicate block, window enforcement"
    status: completed
isProject: false
---

# Attendance Module — Server-Authoritative QR Flow

## Architecture principle: server calculates everything

Admin, student, and API are **separately hosted**. The API is the single source of truth for:

- QR payload URL (`STUDENT_APP_URL` env — never admin `Origin` header)
- Session window (`startsAt` / `endsAt`) — stored and enforced server-side
- Geofence center, radius (from session + settings)
- Whether a mark is accepted (present record) or rejected (no record)
- Present count, duplicate detection, and `scannedAt` timestamp

Frontends only collect inputs (form fields, camera token, GPS coords) and render server responses. No client-side “mark present” decisions.

```mermaid
sequenceDiagram
  participant AdminUI
  participant StudentUI
  participant API
  participant DB

  AdminUI->>API: POST /admin (name, date, startTime, endTime)
  API->>API: combine IST datetime, validate window
  API->>DB: AttendanceSession (inactive)
  AdminUI->>API: POST /admin/:id/activate
  API->>API: rotate token, build QR from STUDENT_APP_URL
  API-->>AdminUI: qrDataUrl, presentCount=0

  StudentUI->>StudentUI: request camera + location permissions
  StudentUI->>StudentUI: scan QR in-app, extract token
  StudentUI->>API: POST /validate-and-mark (token, lat, lng, accuracy)
  API->>API: active, window, geofence, duplicate, GPS rules
  alt valid
    API->>DB: AttendanceRecord (present, scannedAt=now)
    API-->>StudentUI: 200 success
  else invalid
    API-->>StudentUI: 4xx + code + message (no DB write)
  end

  AdminUI->>API: GET /admin/:id/qr (poll or refresh)
  API-->>AdminUI: presentCount from DB
```

---

## Business rules (confirmed)

| Rule | Implementation |
|------|----------------|
| Only successful server-validated marks = present | Create `AttendanceRecord` only on full pass |
| Failed attempts store nothing | HTTP error only; no record |
| No marking after window ends | Server rejects `now > endsAt` with `WINDOW_CLOSED` |
| No marking before window starts | Server rejects `now < startsAt` with `WINDOW_CLOSED` |
| No duplicate records | `@@unique([studentId, sessionId])` + pre-check → `DUPLICATE_ATTENDANCE` |
| Store marking time | `AttendanceRecord.scannedAt` (already in schema; set explicitly on create) |
| Absent = no record | Reports already infer absent ([`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts)) |

---

## End-to-end flows

### Admin flow (revamped UI)

**Page:** [`admin/src/pages/admin/attendance.tsx`](admin/src/pages/admin/attendance.tsx)

1. **Attendance tab** — session list with name, date, window, status (`inactive` / `active` / `closed`), present count
2. **Create Session** button → dialog (mirror quiz create pattern from [`admin/src/pages/admin/quizzes.tsx`](admin/src/pages/admin/quizzes.tsx)):
   - **Name** — reference label (e.g. "Day 1 — Orientation")
   - **Date** — `DatePicker` (separate input, `yyyy-MM-dd`)
   - **Starts at** — `TimePicker` (separate input, `HH:mm`)
   - **Ends at** — `TimePicker` (separate input, `HH:mm`)
   - Submit → `POST /api/attendance/admin` with `{ name, scheduledDate, startTime, endTime }`
3. **Server** combines date + times into `startsAt`/`endsAt`, validates `startsAt < endsAt`, sets `date`, geofence from settings, `active: false`
4. Row action → **Open session** → [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx)
5. **Activate** → server generates QR (student URL + token), sets `active: true`
6. **Monitor** — present count from server; poll every 2s while active; **page refresh** also works (count loaded from API, not local state)
7. **Present mode** — fullscreen QR + live count for projector
8. **Deactivate** — closes scanning (`active: false`); optional after `endsAt`

Remove hardcoded "Create today's session" with fixed 08:00–20:00 ([`attendance.tsx` lines 34–48](admin/src/pages/admin/attendance.tsx)).

### Student flow

**Page:** [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx)

1. Student logs in → home shows attendance status (from server `/api/students/me/dashboard`)
2. **Mark attendance** → `/attendance`
3. **Permission gate (mandatory before scan):**
   - Request **location** via `navigator.geolocation.getCurrentPosition`
   - Request **camera** via `html5-qrcode` / `getUserMedia`
   - If either denied/unavailable → blocking screen with explanation + **Retry** (re-requests permissions)
   - Scan button disabled until both granted
   - Note: browsers cannot re-prompt after permanent deny — Retry re-attempts and guides user to OS/browser settings
4. **Scan QR** in-app (primary path; no dependency on native camera app)
5. On decode → **validating** spinner → `POST /api/attendance/validate-and-mark`
6. **Server response:**
   - **OK** → success screen ("Present", show `scannedAt` time)
   - **Not OK** → warning dialog/card with server `message` + `code` + details; **Try again** returns to permission+scan flow (unless `DUPLICATE_ATTENDANCE` or `WINDOW_CLOSED`)
7. Re-attempt allowed for fixable errors (geo, GPS accuracy, invalid QR after refresh, etc.)

### Server flow (`validate-and-mark`)

**File:** [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts)

Evaluate in order; fail fast with structured `{ error, code, ...details }`:

1. Valid body (token, latitude, longitude, optional accuracy)
2. Token matches active session hash → else `INVALID_QR`
3. Session `active === true` → else `INACTIVE`
4. `startsAt <= serverNow <= endsAt` and `serverNow <= qrExpiresAt` → else `WINDOW_CLOSED`
5. No existing record for `(studentId, sessionId)` → else `DUPLICATE_ATTENDANCE`
6. If geofence enabled: GPS accuracy ≤ max threshold → else `POOR_GPS_ACCURACY`
7. If geofence enabled: haversine distance ≤ radius → else `OUTSIDE_GEOFENCE`
8. **Create record:** `{ status: present, scannedAt: new Date(), latitude, longitude, accuracy, distanceMeters }`
9. Return `{ record, message }`

All datetime/window checks use **server clock** (`new Date()`), not client time. Client timestamp is not trusted for acceptance.

---

## Root causes — mobile scan broken today

| Issue | Location | Fix |
|-------|----------|-----|
| Camera errors swallowed; UI stuck on "Scanning…" | [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx) `startScan()` | try/catch + permission gate |
| No mandatory permission gate before scan | same | block until camera + location granted |
| QR URL built from admin `Origin` (wrong host) | [`api/.../attendance/routes.ts`](api/src/modules/attendance/routes.ts) L200 | `env.STUDENT_APP_URL` |
| Admin create hardcodes today 08:00–20:00 | [`admin/.../attendance.tsx`](admin/src/pages/admin/attendance.tsx) | quiz-style dialog |
| `/today` uses server-local midnight, not IST | API `/today` | `istDayBounds()` |
| Incomplete failure UX (toast only for most errors) | student page | unified warning dialog |

---

## Implementation phases

### Phase A — API (server authority)

**Files:** [`api/src/config/env.ts`](api/src/config/env.ts), [`api/.env.example`](api/.env.example), [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts)

**Env vars:**
```ts
STUDENT_APP_URL: z.string().url().default('http://localhost:5173')
ATTENDANCE_MAX_GPS_ACCURACY_M: z.coerce.number().default(100)
```

**Create session schema** — accept quiz-style fields:
```ts
{ name, scheduledDate: 'yyyy-MM-dd', startTime: 'HH:mm', endTime: 'HH:mm' }
```
Server combines using same local-date pattern as quiz admin (`combine()` logic), stores `date`, `startsAt`, `endsAt`. Validate:
- `startsAt < endsAt`
- `scheduledDate` aligns with session date
- Duplicate date → 409 (existing `@@unique([date])`)

**Activate** — QR payload:
```ts
`${env.STUDENT_APP_URL}/attendance?t=${token}`
```
Return `{ qrDataUrl, payload, session, presentCount }`.

**GET /today** and dashboard attendance — use `istDayBounds()` consistently.

**validate-and-mark** — strict server rules above; explicit `scannedAt: new Date()` on create.

No migration needed — `scannedAt` column already exists.

---

### Phase B — Admin UI (dynamic creation + monitoring)

**File:** [`admin/src/pages/admin/attendance.tsx`](admin/src/pages/admin/attendance.tsx)

- Replace inline name + "Create today's session" with **Create Session** dialog
- Reuse from quizzes: `DatePicker`, `TimePicker`, `combine()`, form validation, `Dialog` shell
- Session list columns: Name, Date, Window, Status badge, Present count, Actions (Open / Activate inline optional)
- Empty state when no sessions

**File:** [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx)

- Session detail + live monitor page
- Show: name, date, window, status, **present count** (from API)
- **Activate / refresh QR** — stores `qrDataUrl` from server; on page refresh, re-fetch session status; if session still active, show "Activate again to refresh QR" (token rotates on activate — document this for ops)
- Poll `GET /admin/:id/qr` every **2s** while `active`
- Present mode (existing fullscreen UI)
- Deactivate with confirm dialog
- Display server `payload` URL for ops verification

Optional improvement: persist last `qrDataUrl` is **not** required — refresh + re-activate is acceptable since page refresh for count is the requirement.

---

### Phase C — Student UI (permission gate + in-app scan)

**File:** [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx)

**State machine:**

| State | Behavior |
|-------|----------|
| `checking_permissions` | Probe location + camera availability |
| `permissions_required` | Blocking card; Retry re-requests both |
| `ready` | Scan button enabled |
| `scanning` | In-app camera (html5-qrcode) |
| `validating` | Spinner while API call in flight |
| `success` | Present confirmed + time |
| `failure` | Warning dialog with server message + Try again |
| `duplicate` | Already marked (terminal) |
| `closed` | Window closed (terminal) |

**Permission gate:**
```ts
async function ensurePermissions(): Promise<'granted' | 'denied'>
```
1. Call `getCurrentPosition` (15s timeout, high accuracy)
2. Call `Html5Qrcode.getCameras()` or short-lived `getUserMedia` probe
3. Return granted only if both succeed; on page entry and on every Retry

**Scanner:**
- try/catch on `start()`, cleanup on unmount, no double-start
- Dynamic `qrbox` (~70% container width)
- Camera fallback: `environment` → `user`
- After decode: stop camera → `validating` → API

**Failure dialog** (reuse [`ConfirmDialog`](student/src/components/confirm-dialog.tsx)):

| Code | Message focus | Retry? |
|------|---------------|--------|
| `OUTSIDE_GEOFENCE` | Distance vs allowed radius | Yes |
| `POOR_GPS_ACCURACY` | GPS too imprecise | Yes |
| `INVALID_QR` | QR expired or invalid | Yes (rescan) |
| `INACTIVE` / `WINDOW_CLOSED` | Outside session window | No |
| `DUPLICATE_ATTENDANCE` | Already present | No |
| Camera/location local errors | Permission instructions | Yes |

Remove reliance on `?t=` deep-link auto-mark on mount as primary path (keep as optional convenience if student opens link while logged in, but still runs permission gate + server validation).

---

### Phase D — Production checklist

| Requirement | Action |
|-------------|--------|
| HTTPS on student domain | Required for camera + geolocation on real phones |
| `STUDENT_APP_URL=https://student.yourdomain.com` | API env in production |
| `CORS_ORIGIN` includes prod admin + student URLs | API env |
| Geofence tuned in admin Settings | Before event day |
| One session per date | Existing DB constraint; show clear error on duplicate create |

**Deferred:** SSE/WebSocket, failed-attempt audit table, auto-deactivate cron.

---

## Files to change

| File | Changes |
|------|---------|
| [`api/src/config/env.ts`](api/src/config/env.ts) | `STUDENT_APP_URL`, GPS accuracy threshold |
| [`api/.env.example`](api/.env.example) | Document new vars |
| [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts) | Server-side create/activate/validate; IST `/today` |
| [`admin/src/pages/admin/attendance.tsx`](admin/src/pages/admin/attendance.tsx) | Quiz-style create dialog, session list |
| [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx) | Live monitor, poll, present mode |
| [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx) | Permission gate, scan lifecycle, failure dialog |

---

## Test plan

1. **Admin create** — dialog with name/date/start/end; server rejects end before start; duplicate date shows error
2. **Admin activate** — QR payload uses `STUDENT_APP_URL`, not admin origin
3. **Admin monitor** — present count increments; page refresh shows updated count
4. **Student permissions** — scan blocked until camera + location granted; Retry re-prompts
5. **Mobile (Chrome + Safari)** — in-app scan succeeds; permission deny shows actionable error (not stuck spinner)
6. **Server window** — mark before `startsAt` or after `endsAt` → rejected, no record
7. **Geofence** — outside radius → warning dialog, no record; inside → present + `scannedAt` stored
8. **Duplicate** — second successful-path attempt → `DUPLICATE_ATTENDANCE`, one record only
9. **Reports** — present/absent matches record presence
