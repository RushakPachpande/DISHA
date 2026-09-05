---
name: Attendance UX geo modes
overview: Reposition attendance “Just marked” announcements off the QR, add session-based QR vs location check-in marking (keeping admin override), and add super-admin campus location presets plus a get-current-coordinates control on Settings.
todos:
  - id: announce-ui
    content: Remove Sonner mark toasts; move Just marked card to footer in AttendanceQrPresentView
    status: completed
  - id: schema-mode
    content: Add AttendanceSession.markMode + AttendanceMarkSource.check_in migration
    status: completed
  - id: api-checkin
    content: Session markMode CRUD; validateAndCheckIn + POST /check-in; activate/deactivate branching
    status: completed
  - id: admin-session-ui
    content: Create/edit markMode; QR page check-in variant
    status: completed
  - id: student-checkin-ui
    content: Student attendance UI branches QR vs location check-in
    status: completed
  - id: presets-api-ui
    content: CampusLocationPreset CRUD + Settings select + get-current-location with progressive permission
    status: completed
  - id: deploy-verify
    content: deploy/CHANGES.md + typecheck / smoke verification notes
    status: completed
isProject: false
---

# Attendance announcements, check-in mode, and campus presets

## Decisions (locked)

- Announcements: **remove Sonner toast**; keep only the styled “Just marked” card, **moved off the QR**.
- Mark methods: **QR**, **Check-in (geo only)**, **Admin override** (unchanged).
- QR vs Check-in is **per session**, editable anytime (including after some students already marked); switching mode does not rewrite existing records’ `source`.
- QR and Check-in stay **time-bounded** (`active` + today + `[startsAt, endsAt]`); admin mark stays **not** time-bounded.
- Campus location presets are a **global** catalog managed by **super_admin**; course Settings pick from the list or type coords manually; radius stays manual.

```mermaid
flowchart LR
  subgraph studentMark [Student self-mark]
    QR[QR session]
    CI[Check-in session]
  end
  subgraph gates [Shared gates]
    Active[active]
    Today[today IST]
    Window[startsAt to endsAt]
    Course[courseId match]
    Geo[geofence if enabled]
  end
  Admin[Admin mark present or absent]
  QR --> Active --> Today --> Window --> Course --> Geo
  CI --> Active --> Today --> Window --> Course --> Geo
  Admin --> Course
```

---

## 1) Reposition “Just marked” (admin projector / present)

**Files:** [`admin/src/lib/attendance-mark-toasts.ts`](admin/src/lib/attendance-mark-toasts.ts), [`admin/src/components/attendance-qr-present.tsx`](admin/src/components/attendance-qr-present.tsx)

- Stop calling `toast.success(...)` in `useAttendanceMarkToasts` (baseline + announcement state only).
- In `AttendanceQrPresentView`, remove the absolute overlay over the QR image; render the same card in the **footer** (above present count / zoom), so the QR image stays fully visible and scannable.
- Leave global `<Toaster />` alone for other admin toasts.

---

## 2) Session mark mode: QR vs Check-in

### Schema / API

**Migration (new only):** on `AttendanceSession` add:

- `markMode` enum `qr | check_in` (default `qr`)

On `AttendanceMarkSource` add:

- `check_in`

**Core logic** ([`api/src/lib/attendance.ts`](api/src/lib/attendance.ts), [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts)):

- Create/PATCH session accept `markMode`.
- Serialize `markMode` on admin session + student context.
- Keep `validateAndMark` for **QR sessions only**; reject if session `markMode !== qr`.
- Add `validateAndCheckIn(studentId, { latitude, longitude, accuracy? })`:
  - Resolve today’s **active** session for the student’s course with `markMode === check_in` (or use `sessionId` from context if safer).
  - Enforce today + `active` + time window (same as QR; for check-in use `endsAt` as expiry — no QR token / `qrExpiresAt` dependency).
  - Require geofence: if course `attendanceLocationEnabled` is false, reject with a clear error (check-in needs location).
  - Haversine vs course campus settings (same as QR).
  - Create record with `source: 'check_in'`.
- `POST /api/attendance/check-in` (student auth) with lat/lng body.
- Activate flow:
  - **QR mode:** existing activate / rotate / multi-display QR unchanged.
  - **Check-in mode:** “Activate” only sets `active` (+ sole-active for course); **no QR token issuance**. Deactivate still clears activity.
- When editing `markMode` QR → check_in while live: clear QR tokens and keep `active` (or require re-activate — prefer clear tokens + keep active if still in window).
- When check_in → QR: clear check-in-only state; require **Activate QR** to issue tokens again.
- `adminMarkAttendance`: unchanged (no window/today/geofence checks).

### Admin UI

- [`admin/src/pages/admin/attendance.tsx`](admin/src/pages/admin/attendance.tsx): create/edit dialog — radio **QR code** | **Location check-in**; show mode badge on session cards.
- [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx): if check-in mode, hide QR / rotate / present; show “Location check-in session” status, activate/deactivate, roster, counts. Keep admin mark dialog.

### Student UI

- [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx) + permissions:
  - Context returns `markMode`.
  - **QR:** current camera + scan flow.
  - **Check-in:** location-only probe (reuse progressive permission helpers; skip camera); primary button **Check in**; call `/api/attendance/check-in`.
  - Copy reflects mode (“Scan the QR…” vs “Check in at the venue”).

---

## 3) Campus location presets + get current coordinates

### Schema / API

New model `CampusLocationPreset`:

- `id`, `name` (unique), `latitude`, `longitude`, `createdAt`, `updatedAt`
- Optional `sortOrder` for stable select ordering

Routes (super_admin only for writes):

- `GET /api/admin/campus-locations` — `requireAdmin` (course admins need the list to pick)
- `POST/PATCH/DELETE /api/admin/campus-locations` — `requireSuperAdmin`

No change to how course campus settings are stored (`CourseProgramSetting` keys stay per-course).

### Admin Settings UI ([`admin/src/pages/admin/settings.tsx`](admin/src/pages/admin/settings.tsx))

**All admins (course Campus card):**

- Select: “Choose location…” from presets → fills lat/lng inputs (editable after).
- Keep manual lat/lng + radius inputs.
- **Use current location** button: request geolocation with progressive retry UX (port the student progressive pattern from [`student/src/lib/attendance-permissions.ts`](student/src/lib/attendance-permissions.ts) into a small admin helper — keep asking / guiding until granted or permanently blocked); on success fill lat/lng.

**Super Admin only section** (same Settings page or adjacent card when `user.role === 'super_admin'`):

- List presets; add / rename / edit coords / delete.
- Optional “Use current location” when adding/editing a preset.

---

## 4) Deploy / verification

- New Prisma migration; append [`deploy/CHANGES.md`](deploy/CHANGES.md) (api migrate + restart; admin + student rebuild).
- Verify: announcement never covers QR; QR mark still window-bound; check-in marks without camera inside fence; check-in rejected outside window/fence; admin mark outside window still works; mode switch QR↔check-in with existing records; presets CRUD + fill + current-location button.
