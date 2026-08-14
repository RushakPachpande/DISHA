---
name: Fix Attendance QR Mobile
overview: "Fix mobile QR scanning in the student app (camera lifecycle, error UX, validation flow) and harden the attendance API for production: correct QR URLs, IST day bounds, structured failure dialogs, and server-side geo/time checks — only successful marks create records (present); everyone else is absent by inference."
todos:
  - id: fix-student-scanner
    content: "Refactor student/src/pages/attendance.tsx: camera lifecycle, error handling, validating state, unified failure cards, location retry"
    status: pending
  - id: fix-api-validation
    content: "API: STUDENT_APP_URL for QR payload, istDayBounds on /today, clock skew + GPS accuracy checks, structured error codes"
    status: pending
  - id: admin-live-polish
    content: "Admin attendance-qr: show payload URL, tighten poll to 2s during active session"
    status: pending
  - id: env-docs
    content: Update api/.env.example with STUDENT_APP_URL and attendance tuning vars
    status: pending
  - id: manual-mobile-test
    content: "Verify on mobile Chrome + Safari: scan, geofence fail, permission denied, deep link from native camera"
    status: pending
isProject: false
---

# Fix Mobile Attendance QR + Production Readiness

## Current flow (already mostly correct)

```mermaid
sequenceDiagram
  participant Admin
  participant API
  participant Student

  Admin->>API: POST /admin (create today's session)
  Admin->>API: POST /admin/:id/activate
  API-->>Admin: qrDataUrl with student URL + token
  Student->>Student: Scan QR (in-app camera or ?t= deep link)
  Student->>Student: getCurrentPosition()
  Student->>API: POST /validate-and-mark
  API->>API: token + window + geofence checks
  alt all pass
    API->>API: create AttendanceRecord (present)
  else any fail
    API-->>Student: 400/409 error, no record
  end
```

**Present/absent policy already matches your requirement:** only `AttendanceRecord` rows with `status: present` count. Reports compute absent as `registered - present` ([`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts)). Failed attempts never write a record.

---

## Root causes — why mobile scan fails today

### 1. Camera errors are swallowed (primary bug)

[`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx) — `startScan()` has **no try/catch**. If the camera is denied, unavailable, or the page is not a secure context (HTTP on a phone), `scanner.start()` throws and the UI stays stuck on **"Scanning…"** forever. The scan error callback is explicitly a no-op: `() => undefined`.

### 2. QR encodes the wrong app URL

[`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts) line 200 builds the QR from `req.headers.origin`. When admin activates from port **5174**, the QR points to the **admin app**, not the student app. Students who scan with the **native camera** land on the wrong origin. In-app scan still extracts the token from the URL, but this breaks the most common mobile workflow.

### 3. Scanner lifecycle gaps

- No cleanup on unmount (camera can stay active after leaving the page)
- No guard against double-start (tap "Scan QR" twice → duplicate `Html5Qrcode` on same DOM node)
- Fixed `qrbox: 220` — not responsive on small/large screens
- No fallback if `facingMode: 'environment'` fails (some desktops / front-camera-only devices)

### 4. Incomplete failure UX

Only `OUTSIDE_GEOFENCE` and `DUPLICATE_ATTENDANCE` get dedicated screens. Other server codes (`INVALID_QR`, `INACTIVE`, `WINDOW_CLOSED`) fall through to a toast and reset — not the dialog/card explaining **what went wrong** that you want.

"Enable location and try again" only resets view; it **does not re-request geolocation**.

### 5. Production gaps (not mobile-specific but block realtime event use)

| Gap | Risk |
|-----|------|
| `/today` uses server-local midnight; dashboard uses `istDayBounds()` | Wrong session on non-IST servers |
| No client clock skew check | Device with wrong date/time can mark outside window |
| GPS `accuracy` stored but never validated | Very imprecise/spoofed coords accepted |
| Admin polls every 5s | Acceptable for induction scale; can tighten |
| HTTP dev on LAN | Camera + geolocation blocked on real phones without HTTPS |

---

## Implementation plan

### Phase A — Fix mobile scan (student app)

**File:** [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx)

Refactor into a small state machine:

| State | UI |
|-------|-----|
| `ready` | Instructions + "Scan QR" button |
| `scanning` | Live camera preview |
| `validating` | Spinner — "Verifying location & attendance…" |
| `success` | Present confirmation (existing) |
| `failure` | Structured error card with reason + retry |

**Scanner fixes:**
- Wrap `startScan()` in try/catch; map errors to `failure` states:
  - `NotAllowedError` → camera permission denied (+ link hint to browser settings)
  - `NotFoundError` / no camera → no camera available
  - insecure context → "Open the student app over HTTPS"
- Add `stopScan()` helper; call on unmount via `useEffect` cleanup
- Block double-start if already scanning
- Dynamic `qrbox`: ~70% of `#qr-reader` width (html5-qrcode supports a function)
- Camera fallback: try `{ facingMode: 'environment' }`, then `{ facingMode: 'user' }`
- After decode: set `validating` (not `ready`) until API responds

**Geolocation fixes:**
- Extract `requestLocation()` helper used by both scan flow and `?t=` deep link
- Retry button calls `requestLocation()` again (not just `setView({ kind: 'ready' })`)
- Increase timeout to 15s for indoor GPS; show accuracy in failure UI when relevant

**Unified failure card** (reuse existing Card + [`ConfirmDialog`](student/src/components/confirm-dialog.tsx) pattern where appropriate):

| Code | Title | Action |
|------|-------|--------|
| `OUTSIDE_GEOFENCE` | Outside venue | Show distance vs allowed radius; retry |
| `LOCATION_DENIED` | Location blocked | OS settings guidance; retry |
| `LOCATION_TIMEOUT` | GPS timeout | Move outdoors / retry |
| `INVALID_QR` | Invalid QR | Rescan |
| `INACTIVE` / `WINDOW_CLOSED` | Session closed | Back to home |
| `DUPLICATE_ATTENDANCE` | Already marked | (existing screen) |
| `CLOCK_SKEW` | Device time incorrect | Fix date/time; retry |
| `POOR_GPS_ACCURACY` | Location too imprecise | Wait for better GPS; retry |
| `CAMERA_DENIED` | Camera blocked | Settings guidance; retry |

Send `clientTimestamp: new Date().toISOString()` in the POST body.

---

### Phase B — API hardening

**File:** [`api/src/config/env.ts`](api/src/config/env.ts) + [`api/.env.example`](api/.env.example)

Add:
```ts
STUDENT_APP_URL: z.string().url().default('http://localhost:5173')
ATTENDANCE_MAX_CLOCK_SKEW_MS: z.coerce.number().default(300_000) // 5 min
ATTENDANCE_MAX_GPS_ACCURACY_M: z.coerce.number().default(100)
```

**File:** [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts)

1. **QR payload** — replace Origin header with `env.STUDENT_APP_URL`:
   ```ts
   const payload = `${env.STUDENT_APP_URL.replace(/\/$/, '')}/attendance?t=${encodeURIComponent(token)}`;
   ```

2. **IST day bounds** — fix `GET /today` to use `istDayBounds()` from [`api/src/lib/ist-date.ts`](api/src/lib/ist-date.ts) (same as dashboard in [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts)).

3. **Extend `markSchema`:**
   ```ts
   clientTimestamp: z.string().datetime().optional()
   ```

4. **New validations in `validate-and-mark`** (before creating record):
   - If `clientTimestamp` provided and `|serverNow - clientTime| > ATTENDANCE_MAX_CLOCK_SKEW_MS` → `CLOCK_SKEW` with details `{ serverTime, clientTime, maxSkewMs }`
   - If geofence enabled and `accuracy > ATTENDANCE_MAX_GPS_ACCURACY_M` → `POOR_GPS_ACCURACY` with `{ accuracyMeters, maxAccuracyMeters }`
   - Keep existing: token, active, window, duplicate, geofence distance

5. **Structured error responses** — all attendance failures return `{ error, code, ...details }` (already supported by [`api/src/lib/errors.ts`](api/src/lib/errors.ts)).

No schema migration needed — failed attempts still write nothing.

---

### Phase C — Admin polish for live event

**File:** [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx)

- After activate, show the **payload URL** below the QR so ops can verify it points to the student domain
- Tighten poll interval to **2s** while session is `active` (present count feels realtime enough for ~500 students without SSE infrastructure)
- Optional small UX: show "Session window" times in present mode

No admin workflow change — daily flow stays: **Create today's session → Live QR → Activate → Present mode → Deactivate**.

---

### Phase D — Production deployment checklist

| Requirement | Action |
|-------------|--------|
| HTTPS on student domain | Required for camera + geolocation on iOS/Android |
| `STUDENT_APP_URL=https://student.yourdomain.com` | Set on API in production |
| `CORS_ORIGIN` includes prod student + admin URLs | Already env-driven |
| `VITE_API_URL` on student/admin if API is on separate host | Existing pattern |
| Geofence tuning | Verify campus lat/lng + radius in admin Settings before event |
| Load test | ~200 concurrent scans in window; DB unique constraint handles races |

**Out of scope (defer unless you ask):** SSE/WebSocket push, failed-attempt audit table, auto-deactivate at `endsAt`. Polling at 2s is sufficient for induction-day monitoring.

---

## Files to change

| File | Changes |
|------|---------|
| [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx) | Scanner lifecycle, failure UX, validating state, clientTimestamp |
| [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts) | STUDENT_APP_URL, IST fix, clock/GPS validation |
| [`api/src/config/env.ts`](api/src/config/env.ts) | New env vars |
| [`api/.env.example`](api/.env.example) | Document new vars |
| [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx) | Payload URL display, faster poll |

---

## Test plan

1. **Desktop Chrome** — scan works, geofence failure shows distance dialog, invalid token shows error card
2. **Mobile Chrome (Android) + Safari (iOS)** — camera opens, scan succeeds, permission-denied shows actionable error (not stuck spinner)
3. **Native camera deep link** — QR from admin activate opens student `/attendance?t=…` on correct domain
4. **Location denied / timeout** — retry actually re-requests GPS
5. **Clock skew** — set device time +10 min → `CLOCK_SKEW` dialog, no record created
6. **Duplicate scan** — second attempt → `DUPLICATE_ATTENDANCE`, still one record
7. **Reports** — student without record shows Absent; successful mark shows Present
8. **Admin present count** — updates within ~2s of successful mark
