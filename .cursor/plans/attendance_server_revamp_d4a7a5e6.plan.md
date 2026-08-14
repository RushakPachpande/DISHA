---
name: Attendance Server Revamp
overview: "Revamp attendance end-to-end: fix LAN dev connectivity (Vite host/HMR/CORS, asset timeouts), token-only QR codes (server-authoritative), consolidated API service layer, and a simplified student/admin UI that only sends scan inputs and renders server responses."
todos:
  - id: cors-host-fix
    content: Add api/src/lib/cors-origin.ts + update app.ts/env for unified dev+prod CORS with private-network support
    status: completed
  - id: vite-lan-fix
    content: "Fix student/admin vite.config.ts: allowedHosts, hmr clientPort, 127.0.0.1 proxy"
    status: completed
  - id: api-attendance-service
    content: Add api/src/lib/attendance.ts service; slim routes, token-only QR, GET /context, POST /mark, GET /admin/:id/status
    status: completed
  - id: student-attendance-rewrite
    content: "Rewrite student/src/pages/attendance.tsx: server context, token-only scan, remove deep-link/stale logic"
    status: completed
  - id: admin-student-align
    content: Update admin attendance-qr + students dashboard to use new endpoints; clean UI copy
    status: completed
  - id: docs-env-update
    content: Update README and .env.example files for mobile dev and production CORS/host rules
    status: completed
isProject: false
---

# Attendance Server Revamp + Dev/Prod Connectivity Fix

## Diagnosis

### `asm-logo.png` timeout
The logo is a **local Vite import** ([`student/src/components/brand.tsx`](student/src/components/brand.tsx)) — not an external URL. `ERR_CONNECTION_TIMED_OUT` means the **phone cannot reach the dev server** for static assets, typically because:

1. **Vite HMR/module URLs point at `localhost`** while the page is opened via LAN IP — browser on phone tries to fetch assets from itself
2. **Windows firewall** blocks inbound 5173/5174
3. **`VITE_API_URL` set to `http://localhost:3000`** in student/admin `.env` — API calls from phone hit the phone's localhost, not your PC

### Attendance-specific fragility
- QR encodes full URL (`STUDENT_APP_URL/attendance?t=…`) — breaks when host is wrong; **unnecessary for in-app scan** (you chose **token-only QR**)
- CORS logic is partial ([`api/src/lib/app-url.ts`](api/src/lib/app-url.ts)) — only allows private IPs when `STUDENT_APP_URL` is localhost
- Student page has stale complexity: `?t=` deep-link auto-mark, URL token parsing, duplicated status logic vs dashboard

---

## Target architecture

```mermaid
sequenceDiagram
  participant AdminUI
  participant StudentUI
  participant API
  participant DB

  AdminUI->>API: POST /admin (create session)
  AdminUI->>API: POST /admin/:id/activate
  API->>API: rotate token, build token-only QR
  API-->>AdminUI: qrDataUrl, token

  StudentUI->>API: GET /context
  API-->>StudentUI: status, canScan, messages
  StudentUI->>StudentUI: camera + location (client only)
  StudentUI->>API: POST /mark (token, lat, lng, accuracy)
  API->>API: validate all rules
  alt pass
    API->>DB: AttendanceRecord
  else fail
    API-->>StudentUI: 4xx + code + message
  end
```

**Rule:** Server decides everything. Frontends never infer present/absent, window state, or QR validity.

---

## Phase 1 — Fix dev/prod connectivity (host + CORS)

### 1a. Vite LAN config ([`student/vite.config.ts`](student/vite.config.ts), [`admin/vite.config.ts`](admin/vite.config.ts))

```ts
server: {
  host: true,           // bind 0.0.0.0, print Network URL
  port: 5173,           // 5174 for admin
  strictPort: true,
  allowedHosts: true,   // accept LAN Host header (Vite 6+)
  hmr: { clientPort: 5173 },  // HMR uses page host, not localhost
  proxy: {
    '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true },
    '/uploads': { target: 'http://127.0.0.1:3000', changeOrigin: true },
  },
},
```

Use `127.0.0.1` for proxy target (always local machine) while serving clients on LAN.

### 1b. Unified CORS ([`api/src/lib/cors-origin.ts`](api/src/lib/cors-origin.ts) — new)

Replace inline logic in [`api/src/app.ts`](api/src/app.ts):

- Parse `CORS_ORIGIN` comma list (works for **production** explicit URLs)
- **`CORS_ALLOW_PRIVATE_NETWORK`** (rename from `ALLOW_LAN_CORS`) — when `true`, allow RFC1918 origins on ports **5173/5174**
- On API startup, if `STUDENT_APP_URL`/`ADMIN_APP_URL` are localhost, **auto-append resolved LAN URLs** to the effective allow-list and log them
- Dev: rejections logged with `console.warn` for debugging

**Env** ([`api/src/config/env.ts`](api/src/config/env.ts), [`api/.env.example`](api/.env.example)):

```env
CORS_ORIGIN=http://localhost:5173,http://localhost:5174
CORS_ALLOW_PRIVATE_NETWORK=true   # false in production
STUDENT_APP_URL=http://localhost:5173
ADMIN_APP_URL=http://localhost:5174
```

Production: set real URLs in `CORS_ORIGIN` + `STUDENT_APP_URL`, set `CORS_ALLOW_PRIVATE_NETWORK=false`.

### 1c. Frontend env guard

Update [`student/.env.example`](student/.env.example) and [`admin/.env.example`](admin/.env.example):

```
# Leave empty in dev — Vite proxy handles /api for LAN and localhost.
# Only set in production when API is on a separate host.
VITE_API_URL=
```

Add startup warning in README if `VITE_API_URL` contains `localhost` while testing on mobile.

---

## Phase 2 — Server attendance service layer

**New file:** [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts)

Extract shared logic currently duplicated in [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts) and [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts):

- `getTodaySession(studentId?)` — IST day bounds
- `studentAttendanceContext(studentId)` — status, canScan, reason, session, record
- `validateAndMark(studentId, token, lat, lng, accuracy)` — all rules, returns record or throws AppError
- `sessionStatus()`, `buildQrToken()`, `buildQrPayload(token)` — **token-only string**

### API routes (clean surface)

| Method | Path | Role |
|--------|------|------|
| `GET` | `/api/attendance/context` | Student — full UI state from server |
| `POST` | `/api/attendance/mark` | Student — submit scan (rename from `validate-and-mark`) |
| `GET` | `/api/attendance/admin` | Admin list |
| `POST` | `/api/attendance/admin` | Admin create |
| `POST` | `/api/attendance/admin/:id/activate` | Admin activate + QR |
| `POST` | `/api/attendance/admin/:id/deactivate` | Admin deactivate |
| `DELETE` | `/api/attendance/admin/:id` | Admin delete |
| `GET` | `/api/attendance/admin/:id/status` | Admin live monitor (rename from `/qr`) |

**Remove stale routes:**
- `GET /today` — replaced by `/context`
- `GET /admin/:id/qr` — renamed to `/admin/:id/status` (clearer; never returned QR anyway)
- Keep `GET /admin/:id/records` for exports/debug

**Backward compat:** temporarily alias `POST /validate-and-mark` → `/mark` and `GET /today` → `/context` for one release, then remove (or remove immediately since apps are co-deployed).

### Token-only QR ([`buildQrPayload`](api/src/modules/attendance/routes.ts))

```ts
// QR encodes ONLY the token — no host dependency
const qrDataUrl = await QRCode.toDataURL(token, { margin: 1, width: 360 });
```

Activate response:
```json
{ "token", "qrDataUrl", "session", "presentCount", "deepLink": "{resolveStudentAppUrl()}/attendance" }
```

`deepLink` is informational only (admin display); scan uses raw token.

---

## Phase 3 — Student UI simplification

**Rewrite** [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx):

1. On mount: `GET /api/attendance/context`
2. Server states drive UI:
   - `present` → success screen (use server `record.scannedAt`)
   - `closed` / `upcoming` / `unavailable` → terminal message from server
   - `pending` + `canScan` → permission gate → scan
3. On scan decode: use **raw decoded text as token** (no `extractToken`, no `?t=` URL parsing)
4. On submit: `POST /api/attendance/mark` with `{ token, latitude, longitude, accuracy }`
5. On error: show server `message` + `code` in dialog; retry if fixable

**Remove:**
- `useSearchParams` / `?t=` deep-link auto-mark
- `extractToken()` URL parsing
- `pendingToken` + triple `useEffect` chain
- Client-side window/status inference

Keep: camera/location permission gate (browser APIs must stay client-side), scanner lifecycle fixes.

---

## Phase 4 — Admin UI cleanup

**[`admin/src/pages/admin/attendance.tsx`](admin/src/pages/admin/attendance.tsx)** — minimal changes (create/list/delete already exist)

**[`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx)**:

- Poll `GET /admin/:id/status` (renamed)
- After activate: show token-only QR + optional deep link from server (not embedded in QR)
- Remove stale copy about "Student URL in QR" — replace with: *"Students scan this code in the student app. QR contains the session token only."*
- Keep present count, present mode, deactivate, delete

---

## Phase 5 — Dashboard alignment

Update [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts) dashboard attendance block to call `studentAttendanceContext()` from shared lib — **one source of truth** for home card status.

---

## Phase 6 — Documentation

Update [`README.md`](README.md):

1. Mobile dev checklist (same WiFi, use Network URL, leave `VITE_API_URL` empty)
2. Windows firewall note for ports 5173/5174/3000
3. Production env template
4. iOS HTTPS limitation for camera/location

---

## Files to change

| File | Action |
|------|--------|
| [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts) | NEW — service layer |
| [`api/src/lib/cors-origin.ts`](api/src/lib/cors-origin.ts) | NEW — unified CORS |
| [`api/src/lib/app-url.ts`](api/src/lib/app-url.ts) | Extend — effective CORS origins |
| [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts) | Slim routes, token-only QR |
| [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts) | Use shared attendance lib |
| [`api/src/app.ts`](api/src/app.ts) | Wire new CORS |
| [`api/src/config/env.ts`](api/src/config/env.ts) | Rename env var |
| [`student/vite.config.ts`](student/vite.config.ts) | LAN/HMR fix |
| [`admin/vite.config.ts`](admin/vite.config.ts) | LAN/HMR fix |
| [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx) | Rewrite — server-driven |
| [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx) | Status endpoint, token-only UX |
| [`README.md`](README.md) | Dev/prod connectivity guide |
| Env examples | Document rules |

---

## Test plan

1. **Desktop localhost** — student/admin load, logo renders, login works
2. **Phone LAN** — open Vite Network URL; logo loads (no timeout); login + API calls succeed
3. **Admin activate** — QR is scannable token-only; present count updates
4. **Student scan** — permissions → scan → server marks present
5. **Server rejects** — outside window, geofence, duplicate — correct dialog, no DB write
6. **Production config** — `CORS_ORIGIN` with prod URLs, `CORS_ALLOW_PRIVATE_NETWORK=false`, no LAN substitution
