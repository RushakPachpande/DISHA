---
name: Dev LAN URL Support
overview: Fix attendance QR and dev mobile testing by auto-resolving LAN-reachable student app URLs when STUDENT_APP_URL is localhost, enabling dynamic CORS for private-network origins, and making Vite dev scripts explicitly use --host so phone testing works before production.
todos:
  - id: api-lan-url
    content: Add api/src/lib/app-url.ts with LAN IP detection and resolveStudentAppUrl(); wire into attendance QR + startup logs
    status: completed
  - id: api-lan-cors
    content: Add ALLOW_LAN_CORS env and dynamic CORS callback in api/src/app.ts for private IP origins on :5173/:5174
    status: completed
  - id: vite-host-scripts
    content: Update student/admin package.json dev scripts to vite --host
    status: completed
  - id: admin-dev-hint
    content: Show server-resolved mobile URL hint on admin attendance-qr page after activate
    status: completed
  - id: readme-mobile-dev
    content: Add README mobile dev testing section for LAN attendance flow
    status: completed
isProject: false
---

# Dev Mode LAN URL Support for Attendance

## Problem

Attendance QR payloads are built from [`STUDENT_APP_URL`](api/src/config/env.ts) which defaults to `http://localhost:5173`. On a phone:

- `localhost` points to the **phone**, not your dev machine — QR deep links fail
- Even **in-app scan** requires opening the student app at a reachable URL first
- Camera/geolocation need a **secure context**; `localhost` works on desktop only; LAN IP over HTTP works on many Android setups but iOS Safari typically needs HTTPS (document this limit)

Vite already sets `host: '0.0.0.0'` in [`student/vite.config.ts`](student/vite.config.ts) and [`admin/vite.config.ts`](admin/vite.config.ts), but the API still embeds `localhost` in QR codes, and [`CORS_ORIGIN`](api/src/app.ts) only whitelists localhost origins — so a phone opening `http://192.168.x.x:5173` gets blocked by CORS.

```mermaid
flowchart LR
  subgraph broken [Broken today]
    API["API builds QR"] -->|"localhost:5173"| QR[QR code]
    Phone["Phone on WiFi"] -->|"cannot reach localhost"| Fail[Scan / auth fails]
  end
  subgraph fixed [After fix]
    API2["API resolveStudentAppUrl()"] -->|"192.168.x.x:5173"| QR2[QR code]
    Phone2["Phone opens same LAN URL"] --> Vite["Vite --host :5173"]
    Vite --> API3["API with LAN CORS allowed"]
  end
```

---

## Approach: server resolves dev URL automatically

Keep production behavior unchanged: if `STUDENT_APP_URL` is a real domain (`https://student.example.com`), use it as-is.

In dev, when `STUDENT_APP_URL` host is `localhost` or `127.0.0.1`, **replace the hostname with the machine's primary LAN IPv4** at runtime. Manual override remains available by setting `STUDENT_APP_URL=http://192.168.x.x:5173` in `api/.env`.

---

## Phase A — API URL resolution

**New file:** [`api/src/lib/app-url.ts`](api/src/lib/app-url.ts)

```ts
// getLanIPv4() — scan os.networkInterfaces(), pick first non-internal IPv4 (192.168.x.x / 10.x / 172.16-31.x)
// isLocalhostUrl(url) — hostname is localhost or 127.0.0.1
// resolveStudentAppUrl(base = env.STUDENT_APP_URL) — if isLocalhostUrl, swap host for getLanIPv4(); cache result at module load
// resolveAdminAppUrl() — same pattern for port 5174 (optional, for startup logs)
```

**Update:** [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts)

- Change `buildQrPayload()` to use `resolveStudentAppUrl()` instead of raw `env.STUDENT_APP_URL`
- Include `studentAppUrl` in activate response (alongside existing `payload`) so admin UI shows the resolved URL

**Update:** [`api/src/index.ts`](api/src/index.ts)

- On startup, log:
  - `Student app URL (QR): http://192.168.x.x:5173`
  - `LAN CORS: enabled` (when active)
  - Hint: *Open this URL on your phone (same WiFi)*

---

## Phase B — Dynamic CORS for LAN dev

**Update:** [`api/src/config/env.ts`](api/src/config/env.ts)

Add:
```ts
ALLOW_LAN_CORS: z.coerce.boolean().default(true)
```
When `ALLOW_LAN_CORS` is true **and** `STUDENT_APP_URL` is a localhost URL, treat dev as LAN-friendly. In production, set `ALLOW_LAN_CORS=false` (or use a non-localhost `STUDENT_APP_URL`).

**Update:** [`api/src/app.ts`](api/src/app.ts)

Replace static `origin` array with a callback:

```ts
origin(origin, callback) {
  if (!origin) return callback(null, true);
  if (staticAllowed.includes(origin)) return callback(null, true);
  if (env.ALLOW_LAN_CORS && isLocalhostUrl(env.STUDENT_APP_URL)) {
    const u = new URL(origin);
    if ([5173, 5174].includes(Number(u.port)) && isPrivateHost(u.hostname))
      return callback(null, true);
  }
  callback(new Error('Not allowed by CORS'));
}
```

Add `isPrivateHost()` helper in `app-url.ts` (RFC1918 + link-local).

**Update:** [`api/.env.example`](api/.env.example)

```env
STUDENT_APP_URL=http://localhost:5173
ALLOW_LAN_CORS=true
# Override for dev if auto-detect picks wrong NIC:
# STUDENT_APP_URL=http://192.168.1.42:5173
```

---

## Phase C — Vite `--host` dev scripts

Vite config already has `host: '0.0.0.0'`. Make dev intent explicit and ensure Vite prints the **Network** URL:

| File | Change |
|------|--------|
| [`student/package.json`](student/package.json) | `"dev": "vite --host"` |
| [`admin/package.json`](admin/package.json) | `"dev": "vite --host"` |

Optional (nice-to-have): add `server.allowedHosts: true` in both vite configs if Vite 8 blocks LAN host header — only if testing shows blocked requests.

Student/admin should keep `VITE_API_URL` **empty** in dev so the Vite proxy handles `/api` (works from phone via LAN IP automatically).

---

## Phase D — Admin UI dev hint

**Update:** [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx)

- After activate, if `payload` host is not `localhost`, show: *"On mobile, open the student app at {origin} (same WiFi) before scanning."*
- Display resolved `studentAppUrl` from API response if provided

No client-side URL guessing — display what the server returned.

---

## Phase E — README mobile dev testing

**Update:** [`README.md`](README.md) — add section **Mobile dev testing (attendance)**:

1. Start API + student + admin with `npm run dev`
2. Note API startup log for LAN student URL (e.g. `http://192.168.1.42:5173`)
3. On phone (same WiFi), open that URL — not localhost
4. Admin → activate QR → scan in student app
5. If geofence blocks you, disable in Admin → Settings or adjust coords
6. **iOS note:** camera/location on non-HTTPS LAN may be restricted; use Android for HTTP LAN tests, or HTTPS via mkcert/tunnel for iOS

---

## Files to change

| File | Change |
|------|--------|
| [`api/src/lib/app-url.ts`](api/src/lib/app-url.ts) | NEW — LAN IP detection + URL resolution |
| [`api/src/config/env.ts`](api/src/config/env.ts) | `ALLOW_LAN_CORS` |
| [`api/.env.example`](api/.env.example) | Document LAN vars |
| [`api/src/app.ts`](api/src/app.ts) | Dynamic CORS callback |
| [`api/src/index.ts`](api/src/index.ts) | Startup logs |
| [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts) | Use `resolveStudentAppUrl()` |
| [`student/package.json`](student/package.json) | `vite --host` |
| [`admin/package.json`](admin/package.json) | `vite --host` |
| [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx) | Mobile dev hint from server payload |
| [`README.md`](README.md) | Mobile dev testing steps |

---

## Test plan

1. **API startup** — logs LAN student URL (not localhost) when `STUDENT_APP_URL` is default
2. **Admin activate** — QR payload shows `http://192.168.x.x:5173/attendance?t=...`
3. **Phone browser** — open LAN student URL; login works (no CORS error)
4. **In-app scan** — permissions + scan + mark present succeeds on Android over HTTP LAN
5. **Manual override** — set `STUDENT_APP_URL=http://10.0.0.5:5173` in `api/.env`; QR uses that exact URL
6. **Production safety** — with `STUDENT_APP_URL=https://student.prod.com`, no LAN substitution; `ALLOW_LAN_CORS=false` blocks private IP origins
