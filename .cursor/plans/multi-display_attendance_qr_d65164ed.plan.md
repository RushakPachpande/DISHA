---
name: Multi-display attendance QR
overview: Keep the hall/projector QR valid when other admins (or the same admin on a phone) open the live session. Each device can issue its own scanable QR for that session instead of rotating the one shared token.
todos:
  - id: schema-tokens
    content: Add AttendanceQrToken model + new Prisma migration; restore-from-backup table if needed
    status: completed
  - id: api-issue-rotate
    content: Activate issues extra tokens by default; rotate:true replaces all; validateAndMark looks up either hash
    status: completed
  - id: admin-ui
    content: Show QR vs Activate vs confirmed Rotate all; update copy and toasts
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for migrate + API restart + admin rebuild
    status: completed
isProject: false
---

# Multi-display attendance QR

## Why the projector QR dies today

Each [`AttendanceSession`](api/prisma/schema.prisma) stores **one** `qrTokenHash`. [`POST /api/attendance/admin/:id/activate`](api/src/modules/attendance/routes.ts) **always** mints a new token and overwrites that hash. The plaintext is returned once and cached in that browser’s `localStorage` ([`admin/src/lib/attendance-qr-session.ts`](admin/src/lib/attendance-qr-session.ts)).

A volunteer phone has no stored image, so the UI tells them to **Refresh QR** — which rotates the hash. Students scanning the projector then get `INVALID_QR`.

```mermaid
sequenceDiagram
  participant Hall as Projector
  participant Vol as VolunteerPhone
  participant API
  participant Student
  Hall->>API: Activate session
  API-->>Hall: QR token A
  Vol->>API: Activate again
  Note over API: Overwrites hash A with B
  API-->>Vol: QR token B
  Student->>API: Scan projector token A
  API-->>Student: INVALID_QR
```

Student marking still requires student login, live window, and geofence. Extra display tokens do not change those rules.

## Approach

Issue **additional** valid tokens for an already-active session instead of replacing the hall token. Each admin device can generate a QR from its login; the projector code stays valid. Same account on a second device also works.

Do **not** persist plaintext tokens. Each display call mints a new secret, stores only its hash, and returns the image to that browser.

Keep one globally active session (existing `updateMany` on activate). Volunteers must open the **same** live session, not a different one.

```mermaid
flowchart TD
  hall[Hall Activate QR]
  hall --> active[Session active]
  active --> tokenA[Token A on projector]
  vol[Volunteer Show QR]
  vol --> tokenB[Token B on phone]
  tokenA --> scan[Student scan either]
  tokenB --> scan
  scan --> present[Same session marked present]
  rotate[Rotate all QRs]
  rotate --> kill[Invalidate A and B]
  deactivate[Deactivate]
  deactivate --> closed[All tokens stop working]
```

## 1. Schema — new `AttendanceQrToken` table

New migration only (do not edit old SQL). Add to [`api/prisma/schema.prisma`](api/prisma/schema.prisma):

```prisma
model AttendanceQrToken {
  id              String   @id @default(uuid())
  sessionId       String   @map("session_id")
  tokenHash       String   @unique @map("token_hash")
  issuedByAdminId String?  @map("issued_by_admin_id")
  createdAt       DateTime @default(now()) @map("created_at")

  session  AttendanceSession @relation(...)
  issuedBy AdminUser?        @relation(...)

  @@index([sessionId])
  @@map("attendance_qr_tokens")
}
```

Keep `AttendanceSession.qrTokenHash` so an in-flight hall QR from before deploy still works.

Relations: `AttendanceSession.qrTokens`, `AdminUser.issuedAttendanceQrTokens` (`onDelete: SetNull` for admin, `Cascade` for session).

Update [`api/prisma/restore-from-backup.ts`](api/prisma/restore-from-backup.ts) table list if it enumerates attendance tables.

## 2. API — issue vs rotate

[`POST /api/attendance/admin/:id/activate`](api/src/modules/attendance/routes.ts) body (optional): `{ rotate?: boolean }`.

**Default (Activate / Show QR)** — used by hall and volunteers:

- Assert session is today; ensure this session is the only `active` one.
- Mint a token, **insert** `AttendanceQrToken` (hash + acting admin id).
- If the session was **inactive**: also set `active: true`, write `qrTokenHash` to this new hash, delete any leftover token rows from an earlier run.
- If it was **already active**: **do not** change `qrTokenHash`. Existing hall/volunteer codes keep working.
- Return `{ session, qrDataUrl, token, deepLink }` as today.

**`rotate: true`** (explicit hall recovery, e.g. leaked screenshot):

- Delete all `AttendanceQrToken` rows for the session.
- Mint one new token, update `qrTokenHash`, insert the new row.
- Confirm in the UI: this invalidates **every** QR including the projector.

**Deactivate / delete session:** set `active: false` (scans already fail on `session.active`). Delete child token rows on deactivate/delete for cleanup.

**Student scan** in [`validateAndMark`](api/src/lib/attendance.ts): resolve session by `AttendanceQrToken.tokenHash` **or** `AttendanceSession.qrTokenHash` (deploy-safe). Then keep existing active / window / duplicate / geofence / admin-lock checks.

Cap optional but cheap: reject issuing more than ~50 live tokens per session (`400` with a clear message) so a stuck retry loop cannot grow unbounded.

## 3. Admin UI

[`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx):

- **Inactive, no local QR:** primary **Activate QR** (default POST). Toast: session is live.
- **Active, this device has no QR:** primary **Show QR** (default POST). Copy: this does **not** replace the hall code. Toast: QR ready on this device; other screens stay valid.
- **This device already has a QR:** keep showing it from `localStorage`. Do **not** put **Refresh QR** on the primary button.
- Secondary **Rotate all QRs** with confirm: *Invalidates every QR currently shown, including the projector.* Calls `{ rotate: true }`, then stores the new image on **this** device only. Other devices must tap **Show QR** again.
- Update empty-state and helper copy that currently warn “Refresh invalidates any QR on another screen”.

No student-app changes. Present-mode popup still reads this browser’s stored image.

## 4. Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull → `api/` `npm ci` → `npx prisma migrate deploy` → restart API → rebuild/re-serve admin.

## Hall + volunteer flow after the fix

1. Hall admin opens today’s session on the PC → **Activate QR** → projector present mode.
2. Volunteer signs in on a phone → opens the **same** live session → **Show QR**.
3. Students scan hall or phone; both mark the same session.
4. **Deactivate** on any admin closes scanning for all codes. **Rotate all QRs** only when a code must be killed on purpose.
