---
name: Onboarding and QR sync
overview: Fix stuck students who already have a group by making onboarding skip completed steps and recover from GROUP_LOCKED. Fix live attendance QRs so Rotate all and Deactivate propagate to every admin device automatically, instead of leaving stale cached codes until a manual deactivate/reactivate.
todos:
  - id: onboarding-gate
    content: Fix onboardingState group completeness; include onboarding on GROUP_LOCKED; optional lock-heal when groupId is set
    status: completed
  - id: onboarding-ui
    content: Inverse onboarding redirects; group-select uses POST onboarding and recovers from GROUP_LOCKED
    status: completed
  - id: qr-generation
    content: Add AttendanceSession.qrGeneration, bump only on global replace, expose on status
    status: completed
  - id: qr-admin-sync
    content: Poll qrGeneration/active; auto-reissue Show QR after rotate; auto-clear on deactivate; keep Show QR visible
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for API migration + admin/student rebuilds
    status: completed
isProject: false
---

# Onboarding skip + attendance QR sync

Two independent bugs. Both are already half-specified in code; the gaps are what leave users stuck.

## 1. Students already in a group still hit group selection

**Cause:** The server sends students to group selection unless **both** `groupId` and `groupSelectionLocked` are set ([`api/src/lib/onboarding.ts`](api/src/lib/onboarding.ts)). Onboarding pages have **no inverse guard** — [`RequireOnboarding`](student/src/components/guards.tsx) only blocks the dashboard; it never redirects *off* `/onboarding/group` when the student is already complete. Confirming again hits `GROUP_LOCKED` in [`POST /api/students/me/group-selection`](api/src/modules/students/routes.ts) and the page stays put.

That matches the intermittent stuck loop: successful join + stale client `nextStep`, back button, or admin-assigned `groupId` while the student is still on the group URL.

```mermaid
flowchart TD
  login[Login GET me]
  step{onboarding.nextStep}
  profile["/onboarding/profile"]
  group["/onboarding/group"]
  dash[Dashboard]
  locked[GROUP_LOCKED toast stuck]
  login --> step
  step -->|missing required profile| profile
  step -->|no groupId| group
  step -->|complete| dash
  group -->|already locked| locked
```

**Server (source of truth)**

- In [`onboardingState()`](api/src/lib/onboarding.ts): treat group as done when `groupId` is set (`groupNeeded = !student.groupId`). Do not send someone who already has a group back to selection.
- Keep profile gating as: `fullName`, `specializationId`, `collegeId`, `phone`. **Do not** start requiring `collegeEmail` (it remains optional; it was only an example of “ask only if missing”).
- Chairman step unchanged: only if enabled and not viewed.
- On `GROUP_LOCKED`, still return 409 but include `onboarding` (and user) so the client can leave the page. No admin intervention.
- Optional heal (no migration): if `groupId` is set and `groupSelectionLocked` is false (legacy/manual rows), set lock when computing onboarding or on `GET /me` so “already in a group” cannot re-select.

**Student app**

- Add an inverse onboarding redirect (shared helper used by profile / chairman / group pages, or tighten [`RequireStudent`](student/src/components/guards.tsx) on those routes): if `onboarding.nextStep` is ahead of the current page (including `dashboard`), `Navigate` there. Example: already complete → `/`; already grouped but missing college → profile only, never group.
- [`group-select.tsx`](student/src/pages/group-select.tsx): apply `user`/`onboarding` from the POST body (API already returns them). On `GROUP_LOCKED`, `refreshMe()` then `navigate('/')` — treat as already done, not a dead end.

After login, selection/registration screens open **only** for missing required data.

---

## 2. Attendance: Rotate all / Deactivate must update every admin screen

Current API already supports **independent per-display tokens** ([`issueAttendanceQrDisplay`](api/src/lib/attendance.ts)): `rotate: false` adds a token; `rotate: true` deletes all tokens and issues one new one.

The failure mode is **client cache**, not token math:

- [`attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx) hides **Show QR** once `localStorage` has any image.
- After **Rotate all QRs**, other devices keep showing the **old** image. Status poll only clears storage when `session.active` becomes false — so only deactivate/reactivate unsticks them.
- Present-mode popup ([`attendance-qr-display.tsx`](admin/src/pages/admin/attendance-qr-display.tsx)) also only reads stored image.

You asked: **Rotate all** and **Deactivate** should apply on every other admin device automatically (auto-refresh the page/QR).

```mermaid
sequenceDiagram
  participant Hall as HallPC
  participant Vol as VolunteerPhone
  participant API
  Hall->>API: Rotate all
  API-->>Hall: New token plus bumped qrGeneration
  Note over Vol: Status poll sees generation change
  Vol->>API: Show QR rotate false
  API-->>Vol: Fresh valid token
  Note over Hall,Vol: Both QRs work again
```

**API**

- New Prisma field on `AttendanceSession`, e.g. `qrGeneration Int @default(0)` (new migration only — do not edit old SQL).
- Increment `qrGeneration` only in `replaceSessionQrToken` (first activate + Rotate all). Do **not** increment on `addSessionQrToken` (Show QR / auto-reissue).
- Include `qrGeneration` (and `active`) on `GET /admin/:id/status`.
- Keep `makeSoleActiveSession` as-is (only one live session). Show QR on an already-active session must keep using `addSessionQrToken`, never a full replace.

**Admin**

- Persist `qrGeneration` next to the stored image in [`attendance-qr-session.ts`](admin/src/lib/attendance-qr-session.ts).
- Existing 2s status poll: if `session.active` is false → clear stored QR (already there). If `qrGeneration` is **greater** than the stored generation → this device was invalidated: automatically call activate with `{ rotate: false }` (same as Show QR), update the image, and refresh present mode. Skip auto-reissue on the device that just rotated (its stored generation already matches).
- Keep **Show QR** visible even when an image is cached, so a device can recover without deactivate.
- Deactivate on any admin: other clients already poll `active`; ensure they clear QR **and** present windows immediately when `active` flips false (tighten the existing effect so it does not depend on being the deactivating tab).

**Not changing:** student scan path (`findSessionByQrToken` → display table, fallback to `qrTokenHash`). Multiple valid QRs remain until an explicit Rotate all.

---

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull, `api` `npm ci`, `npx prisma migrate deploy`, restart API, rebuild admin + student static apps.
