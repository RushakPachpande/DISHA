---
name: Attendance permission resolver
overview: Silently check whether location and the rear camera already work; skip the resolver on working phones. Show native prompts only when permissions are missing (first visit or after site data wipe). If they fail, classify GPS-off vs blocked vs timeout and unblock with device-specific steps. Always open the back camera for scanning.
todos:
  - id: perm-helpers
    content: "attendance-permissions.ts: silent working-check first, prompt only if missing, rear-camera probe, GPS/error classification"
    status: completed
  - id: perm-gate-ui
    content: Show permission gate only when check fails; iOS/Android/GPS-off copy; Try again; auto-retry on tab focus only while blocked
    status: completed
  - id: wire-attendance
    content: "attendance.tsx: skip gate when working; rear cameraId/environment only; refresh GPS before mark; ConfirmDialog retries"
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for student rebuild
    status: completed
isProject: false
---

# Attendance permission resolver (camera + location)

Student attendance in [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx) currently asks once, then gets stuck on generic errors (`Location timed out`, html5-qrcode `Cannot open camera`). After a first **Don’t Allow**, tapping again fails immediately because **no website can force a second native prompt** on iOS Safari or Chrome. That is a browser security rule, not a missing function.

Working phones must **not** enter a permission loop. The resolver only appears when something is actually broken.

**Check first, ask only if needed:**

1. On the attendance page, **silently** test whether location and the **rear camera** already work (Permissions API when present, then a working probe). Already-granted sites do **not** show a native prompt.
2. If both work → skip the gate, go straight to scanning with the **back camera**.
3. If permissions are missing (`prompt` / unknown) — first visit, or after the student **clears cookies / site data** (Chrome resets origin permissions with that) — show **Enable access**. That tap is the only time we trigger native Location + Camera sheets.
4. If permission is already granted but GPS is off, the fix times out, or the camera is in use → show the resolver for **that** problem. Do **not** re-ask Camera/Location.
5. If the site is hard-blocked (`denied`) → show device-specific unblock steps; do not call the APIs in a loop.

A native iOS/Android wrapper (Capacitor) is the only way to truly re-prompt after a hard deny and to open Settings. That is out of scope; this stays in the existing HTTPS student web app.

```mermaid
flowchart TD
  openPage[Open attendance]
  openPage --> silentCheck[Silent working check]
  silentCheck --> bothOk{Location plus rear camera work?}
  bothOk -->|yes| scan[Scan with back camera]
  bothOk -->|permissions missing| enableBtn[Show Enable access]
  bothOk -->|granted but GPS off or timeout| locOff[Resolver turn on Location]
  bothOk -->|hard denied| blocked[Resolver unblock steps]
  bothOk -->|camera in use or missing| camOther[Resolver camera-specific copy]
  enableBtn --> userTap[Tap Enable access]
  userTap --> nativePrompt[Native Location then Camera sheets]
  nativePrompt --> silentCheck
  locOff --> resume[Try again or return from Settings]
  blocked --> resume
  camOther --> resume
  resume --> silentCheck
```

## 1. Permission helpers (student app only)

New [`student/src/lib/attendance-permissions.ts`](student/src/lib/attendance-permissions.ts) — presentation-layer browser APIs only; no API/business-rule changes.

**Device:** classify `ios-safari` | `ios-chrome` | `android-chrome` | `in-app` | `other` from UA. In-app browsers (Instagram, WhatsApp, Facebook) often cannot open camera; tell the student to open in Safari or Chrome.

**Silent working check** (`probeAttendanceHardware`) — runs on page load when `canScan` (no extra “Allow” tap if already working):

- Query `navigator.permissions` for `geolocation` and `camera` when the browser supports it. Safari iOS often cannot query geolocation; never treat a query failure as deny.
- If state is `granted` or query is unavailable: attempt a **working probe** (location fix + rear-camera stream). Already-granted origins do **not** show a permission sheet.
- If either state is `prompt` / unknown (including after **Clear cookies and site data**): **stop**. Do not call `getUserMedia` / geolocation automatically — that would surprise-prompt working-looking sessions. Return `needs-prompt` and wait for **Enable access**.
- If state is `denied`: return `blocked` immediately. Do **not** call the APIs in a loop.

**Location** (`requestLocationFix`):

- Prefer `watchPosition` with a deadline (more reliable on iOS than one-shot `getCurrentPosition`), then clear the watch.
- Phase 1: `enableHighAccuracy: true`, ~20s.
- Phase 2 on timeout/unavailable: `enableHighAccuracy: false`, ~15s.
- Classify:
  - `permission-denied` — site blocked Location
  - `services-off` — `POSITION_UNAVAILABLE` (GPS / Location Services off; permission may already be granted)
  - `timeout` — no fix in time (indoors / weak GPS)
  - `granted` — lat/lng/accuracy
- Native Location sheet only from the **Enable access** tap, and only when the silent check returned `needs-prompt`.

**Camera — back camera only** (`requestRearCamera` / scanner start):

- Never start with unconstrained `{ video: true }` or `facingMode: 'user'` — those open the **selfie** camera on many phones (especially iOS).
- Probe and scan with **rear** preference, in order:
  1. `enumerateDevices` / `Html5Qrcode.getCameras()` → pick the id whose label matches `back` / `rear` / `environment` (or the non-front camera).
  2. Else `{ video: { facingMode: { exact: 'environment' } } }`, then `{ ideal: 'environment' }`.
  3. Front / `user` camera is **last resort only** if no rear device exists; show a short note that the front camera is in use.
- Stop probe tracks immediately so html5-qrcode can reopen the same rear camera.
- Map library string errors (`Cannot open camera`, Permission denied) to the same codes as `NotAllowedError` / `NotReadableError` / `NotFoundError`.

**When to show a native prompt:** only `needs-prompt` (never asked, or origin permissions wiped with site data). Granted + GPS-off is **not** a prompt; it is Control Center / Location Services copy.

## 2. Resolver UI on the attendance page

New presentational piece e.g. [`student/src/components/attendance-permission-gate.tsx`](student/src/components/attendance-permission-gate.tsx), used from [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx) **only when the silent check did not pass**.

- **Working device:** hide the gate. Show the scanner and start (or offer **Start camera**) on the **back camera**. No “Enable access”, no second permission sheets.
- **Needs prompt:** checklist + one large **Enable access** button (user gesture required on iOS). After success, hide the gate.
- **Granted but not working / hard deny:** checklist + device steps + **I’ve allowed it — Try again**. No native prompt unless the re-check now reports `needs-prompt`.

Checklist when visible: Location (waiting / allowed with accuracy / needs action), Camera (waiting / rear ready / needs action).

When blocked, show **plain-language** steps for that device — not “app info” / Android-only lock icon:

**iPhone Safari — Camera or Location blocked**

1. Tap **AA** (or the site name) in the address bar
2. Tap **Website Settings**
3. Set **Camera** and **Location** to **Allow**
4. Return here and tap **I’ve allowed it — Try again**

**iPhone — Location / GPS off** (permission already allowed)

1. Swipe down from the top-right to open Control Center
2. Turn on the Location arrow
3. If needed: Settings → Privacy & Security → Location Services → On, and allow **Safari Websites**

**Android Chrome — blocked**

1. Tap the lock icon next to the URL
2. Permissions → Camera / Location → Allow
3. Return and tap Try again

**Android — Location off**

1. Swipe down and turn **Location** on (Precise / High accuracy if shown)

Also: HTTPS / insecure-context alert stays; camera-in-use and no-camera keep specific copy.

**Resume without looping:** on `visibilitychange` / `pageshow` / `focus`, re-run the **silent** check **only while the gate is showing** (blocked / GPS-off / needs-prompt). If the student is already scanning successfully, do nothing — no extra prompts, no restart. Manual **Try again** runs the same silent check, then Enable access only if still `needs-prompt`.

Keep location **refreshable** in the background of a working session (re-read GPS immediately before `POST /api/attendance/mark`) without opening the gate again unless that refresh fails.

## 3. Scanner + failure dialog (existing bugs)

In [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx):

- Start html5-qrcode only after the rear-camera probe succeeds; pass that **rear `cameraId`**. Do not use the current ladder that tries `facingMode: 'user'` as soon as rear HD fails — that is what opens the selfie camera.
- Rear-only fallback: rear deviceId → `environment` exact → `environment` ideal. Front camera only if no rear device exists.
- Parse html5-qrcode’s generic **Cannot open camera** through the resolver, not raw `err.message`.
- **Try again** on `ConfirmDialog` must re-run the silent check / scan restart — today it only closes the dialog (`onConfirm={() => setFailure(null)}`). If hardware is still working, resume scanning; do not send the student through Enable access again.
- Keep `#qr-reader` mounted; stop/clear the scanner before every restart so iOS does not hold a dead track.

No API, schema, or admin changes. Server geofence stays authoritative.

## 4. Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull → rebuild student (`npm ci && npm run build`) → re-serve student static files. No migration, no API restart unless you ship other pending API work in the same release.
