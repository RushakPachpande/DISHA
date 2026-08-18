---
name: Attendance dialog QR
overview: Add Total / Present / Absent sections to the attendance marks dialog, and keep an activated QR visible and unchanged when the admin leaves the session page—so it can stay on a second screen while they work elsewhere. Geofence and scan rules stay as they are.
todos:
  - id: status-roster
    content: Extend GET /attendance/admin/:id/status with registeredCount, absentCount, and absentStudents
    status: completed
  - id: dialog-ui
    content: Restyle marks dialog with Total/Present/Absent tiles, tabs, and lists; update session summary row
    status: completed
  - id: qr-store
    content: Add client QR store; restore same QR on return; rotate only on Activate/Refresh or deactivate+activate
    status: completed
  - id: display-window
    content: Pop-out display route + Present mode window.open; layout Live QR chip; do not close on navigation
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for API restart and admin rebuild
    status: completed
isProject: false
---

# Attendance roster dialog and persistent QR

## 1. Sectioned attendance dialog

Today the dialog in [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx) only lists present scans (`recentMarks`). There is no registered or absent roster.

**API** — extend `GET /api/attendance/admin/:id/status` in [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts) (and [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts)):

- Keep existing `session` + `recentMarks` (present scans, newest first).
- Add `registeredCount` = current student roster size (same universe as attendance Excel export: all students in the DB at request time).
- Add `absentCount` = `registeredCount - presentCount`.
- Add `absentStudents`: `{ id, studentName }[]` for students with no record on this session, sorted by name.

`absent = registered − present` matches reports. Students added while the session is live show up on the next poll. **Do not change** `validateAndMark`, campus settings, or student scan geofence.

**Admin UI** — restyle `PresentMarksDialog`:

- Wider sheet (`max-w-2xl`), tighter header, three summary tiles: **Total**, **Present**, **Absent**.
- Tabs (existing [`admin/src/components/ui/tabs.tsx`](admin/src/components/ui/tabs.tsx)): Total | Present | Absent, with counts on the triggers.
- **Present**: current list (name + scan time; DEV clear-mark unchanged).
- **Absent**: names of those not marked; empty copy when everyone is present.
- **Total**: full roster with a Present/Absent badge (scan time when present).
- Session page summary button becomes the same three-count row and still opens the dialog.

Polling stays at 2s while `session.active`, so counts and lists update as students scan.

## 2. QR stays the same and stays on screen after leaving the page

**Why it breaks today:** activate returns a PNG data URL that is only `useState` on `AttendanceQrPage`. The server stores a **hash**, not the raw token, so the image cannot be rebuilt without rotating. Leaving the route unmounts the page: the image is gone. The session stays `active`, but the next **Activate QR** call always issues a **new** token and invalidates the code on the projector.

```mermaid
flowchart LR
  activate[Activate or Refresh QR]
  store[Client QR store]
  page[Session page]
  display[Display window]
  other[Other admin pages]
  activate --> store
  store --> page
  store --> display
  page -->|navigate| other
  display -->|stays open| display
  other -->|return| page
```

**Client store** — new [`admin/src/lib/attendance-qr-session.ts`](admin/src/lib/attendance-qr-session.ts):

- Hold `{ sessionId, qrDataUrl, deepLink }` in memory + `sessionStorage` (same-tab restore) and `localStorage` (display window).
- Hydrate the session page from the store when `session.active` and IDs match. **Do not** call activate on mount or on navigation back.
- Clear the store on deactivate, delete, or when status says the session is no longer active (including another session being activated).

**Token rotation stays explicit only:**

- **Activate QR** / **Refresh QR** → existing `POST .../activate` (new token, new image, update store + display window).
- **Deactivate** then activate again → new token.
- Navigating away, returning, or browser-refreshing the admin tab **must not** rotate.

**Second-screen display** — Present mode becomes a **named pop-out window** so the admin SPA can navigate while the QR stays up:

- New route **outside** `AdminLayout`: `/admin/attendance/:id/display` (still `RequireAdmin`), fullscreen UI reused from current present mode (brand, session name, QR, live present count, zoom).
- `window.open(..., 'pgdm-attendance-qr')` from **Present mode**; reuse the same window if already open. If the popup is blocked, fall back to in-page fullscreen as today.
- The display window reads the stored image and polls status itself. Unmounting `AttendanceQrPage` must **not** close it. Close/clear only on deactivate, delete, or Refresh QR (image updates in place, same window).
- Compact **Live QR** chip in [`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx) while a stored session is active: session name, present count, Open display / Go to session.

Copy updates: remove “Activate again to display a fresh QR” / “After a page refresh, re-activate…”. If the session is live but this browser has no stored image, say the session is already active and **Refresh QR** will issue a new code (invalidating the one on the other screen).

## 3. Geofence

No changes to [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts) `validateAndMark`, [`api/src/lib/geo.ts`](api/src/lib/geo.ts), settings, or the student scan page. Location on/off, campus lat/lng, and radius remain whatever the admin set under Settings.

## 4. Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): API restart (status payload) + admin rebuild. No migration, no new env vars.
