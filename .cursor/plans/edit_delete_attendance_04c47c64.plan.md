---
name: Edit delete attendance
overview: Add staff edit dialogs (admins/mentors), password-gated permanent deletes for students/admins/mentors, and admin attendance present/absent overrides that bypass QR/window/geofence, lock the session against student re-scans, and leave existing quiz scores untouched.
todos:
  - id: staff-edit
    content: Extend PATCH /api/admin/admins/:id with name/email; add edit dialogs on Admins and Mentors pages
    status: completed
  - id: delete-users
    content: Password-gated DELETE for students/admins/mentors; warning dialog with left-side delete button; keep deactivate
    status: completed
  - id: attendance-schema-api
    content: "Migration: absent status, source, markedByAdminId, optional geo; admin upsert; lock student re-scan; fix context/history/roster counts"
    status: completed
  - id: attendance-admin-ui
    content: Roster + student-detail present/absent actions with confirm copy; Admin vs QR badge; export source column
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for migration, API restart, admin (and student if needed) rebuild
    status: completed
isProject: false
---

# Edit users, permanent delete, admin attendance override

Three admin-only changes. Mentors stay view-only. Deactivate stays as the non-destructive option.

```mermaid
flowchart TD
  admin[Admin]
  admin --> edit[Edit dialog name/email/group]
  admin --> del[Delete dialog + admin password]
  admin --> att[Session roster Mark present/absent]
  att --> upsert[Upsert AttendanceRecord source admin]
  upsert --> quiz{Any present record today?}
  quiz -->|yes| unlock[Quiz start allowed]
  quiz -->|no| block[ATTENDANCE_REQUIRED]
  studentScan[Student QR scan] --> locked{Existing source admin?}
  locked -->|yes| reject[Reject: locked by admin]
  locked -->|no| existingQr[Existing QR present/window/geo checks]
```

## 1. Edit admins and mentors

Students already have an edit dialog. Staff do not — [`patchAdminSchema`](api/src/modules/admin/routes.ts) only allows `isActive` and `groupId`.

**API:** extend `PATCH /api/admin/admins/:id` with `name` and `email` (normalized unique). Mentors still use `groupId` (existing `assertGroupAvailable`). Keep password on the KeyRound reset, not in the edit dialog.

**UI:** Pencil on each row in [`admins.tsx`](admin/src/pages/admin/admins.tsx) and [`mentors.tsx`](admin/src/pages/admin/mentors.tsx), same Dialog pattern as [`students.tsx`](admin/src/pages/admin/students.tsx):
- Admins: name, email, active/inactive
- Mentors: name, email, group, active/inactive

## 2. Permanent delete (students, admins, mentors)

No DELETE endpoints exist today. Prisma already cascades student children (`AuthSession`, `AttendanceRecord`, `QuizAttempt` → responses, `ReflectionSubmission` → answers, `IndividualActivityScore`, `ReattemptGrant`). Admin/mentor delete only cascades `AuthSession`; group assignment is released.

**API** (`requireAdmin`):
- `DELETE /api/students/:id` body `{ password }`
- `DELETE /api/admin/admins/:id` body `{ password }`

Verify the **acting admin’s** password with `bcrypt.compare`. Write `auditEvent` then delete.

**Guards:**
- Cannot delete yourself
- Cannot delete the last remaining admin (active or not — never leave zero admins)
- 404 if missing

**UI:** new [`admin/src/components/delete-user-dialog.tsx`](admin/src/components/delete-user-dialog.tsx) (do not reuse prune-password copy in [`confirm-dialog.tsx`](admin/src/components/confirm-dialog.tsx)).
- Warning theme (amber header, `TriangleAlert`)
- Title like `Delete student permanently?`
- Body in readable size (`text-sm` / `text-base`), not tiny muted copy. State: this cannot be undone; named user + email; linked data will be removed.
  - Student: sessions, attendance, quiz attempts/answers, reflections, individual activity scores
  - Admin/mentor: sign-in sessions; mentor group is unassigned. Attendance overrides they set stay (`markedByAdminId` SetNull)
- Password field labeled **Your admin password**
- Footer: **Delete permanently** on the **left** (`justify-between`); **Cancel** on the **right** (opposite of the usual confirm-on-the-right muscle memory). Disable Delete until password is non-empty.

Keep existing Deactivate. Add a Trash button on students, admins, and mentors tables (and student cards). No bulk delete.

## 3. Admin attendance override (critical)

Today only students can create records, and only during the live window + geofence via [`validateAndMark`](api/src/lib/attendance.ts). Quiz start uses [`hasTodayAttendanceMarked`](api/src/lib/attendance.ts): any **`status: present`** record for **today (IST)** unlocks the quiz. That check stays.

**Chosen behavior (confirmed):**
- Marking absent **does not** void quiz attempts or leaderboard points. It only blocks **new** starts if they no longer have a present record today.
- After an admin sets a session, the **student cannot scan that session again**. Only an admin can change it.

### Schema (new migration only)

[`AttendanceRecord`](api/prisma/schema.prisma):
- `status`: add `absent` to `AttendanceRecordStatus` (today it is `present` only)
- `source`: new enum `qr | admin`, default `qr`
- `markedByAdminId String?` → `AdminUser` with `onDelete: SetNull`
- Make `latitude`, `longitude`, `distanceMeters` optional (QR still writes them; admin marks do not)

Do not edit old migrations.

### Student scan ([`validateAndMark`](api/src/lib/attendance.ts))

If a record already exists for that student+session:
- `source === 'admin'` → `403` `ATTENDANCE_LOCKED_BY_ADMIN` (“An administrator has set your attendance for this session.”)
- otherwise existing duplicate / already-present behavior

[`contextStatusForSession`](api/src/lib/attendance.ts) must key off **status**, not “any record”:
- `present` → already recorded, `canScan: false`
- `absent` (admin) → not present, `canScan: false`, message that an administrator set attendance
- no record → existing upcoming / pending / closed window logic

Update [`studentAttendanceHistory`](api/src/lib/attendance.ts) so an `absent` row is not shown as present.

### Admin mark API

`PUT /api/attendance/admin/:sessionId/records/:studentId` (`requireAdmin`)

Body: `{ status: 'present' | 'absent' }`

- Session and real (non-ghost) student must exist
- **Skip** QR, window, `session.active`, and geofence
- Upsert on `(studentId, sessionId)`: set `status`, `source: 'admin'`, `markedByAdminId`, `scannedAt: now()`; clear geo fields on admin writes
- Audit `attendance.admin.mark` with previous/next status and source
- Return updated roster payload (same shape as status/roster)

[`attendanceAdminStatus`](api/src/lib/attendance.ts) / `loadAbsentStudents`:
- Present count = records with `status: present` (exclude ghosts as today)
- Absent = registered − present (students with `absent` records or no record)
- Serialize `source` and `markedByAdmin` name on marks so the UI can badge **Admin** vs **QR**

Keep the existing **dev-only** record DELETE. Production path is this upsert.

Mentor `GET /api/mentor/attendance` stays read-only; include the new status/source so mentors see admin marks.

### Quiz impact (no extra quiz code)

Mark **present** after the window → `hasTodayAttendanceMarked` becomes true → student can start today’s quiz if `requireAttendance` (quiz window still applies).

Mark **absent** on their only present session today → next `POST /api/attempts/start` fails with `ATTENDANCE_REQUIRED`. Already-started or submitted attempts are left alone.

If they have another **present** session the same day, quiz stays unlocked.

### Admin UI

Primary: [`attendance-marks-dialog.tsx`](admin/src/components/attendance-marks-dialog.tsx) on the session page (open while live **or** after close).

- Present rows: **Mark absent**
- Absent rows: **Mark present**
- Badge `Admin` vs scan time for QR
- Short warning confirm (no password): present copy explains they can start today’s quiz; absent copy explains they cannot scan this QR again and existing quiz scores stay
- After success, invalidate `att-status`, roster, dashboard/report queries

Secondary: [`student-detail.tsx`](admin/src/pages/admin/student-detail.tsx) Attendance tab — same present/absent per session for that student (late arrivals found by name).

Exports: add a Source column (QR / Admin).

## 4. Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull → `api/` `npm ci` → `npx prisma migrate deploy` → restart API → rebuild admin (student rebuild only if history/context copy changes).
