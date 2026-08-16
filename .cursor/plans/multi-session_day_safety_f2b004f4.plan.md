---
name: Multi-session day safety
overview: Allow multiple attendance sessions per day, restrict marking to today’s currently activated in-window session, keep deletes cascading into reports, and label exports per session.
todos:
  - id: schema-multi-session
    content: Drop unique(date); add unique(date, name) + index(date); update Prisma error mapping
    status: completed
  - id: mark-activate-today
    content: Reject mark/activate unless session is today IST, active, and in window; deactivate other sessions on activate
    status: completed
  - id: student-context
    content: Pick live today session for scan UI; keep quiz gate as any present mark today
    status: completed
  - id: delete-copy-reports
    content: Strengthen delete confirmations; export/report columns as date + session name
    status: completed
isProject: false
---

# Multiple sessions per day and mark-time safety

## What the app does today

- [`AttendanceSession`](api/prisma/schema.prisma) has `@@unique([date])`, so only one session per calendar day. Create already returns “An attendance session already exists for this date”.
- Students can **view** past sessions in admin; marking is token-based. [`validateAndMark`](api/src/lib/attendance.ts) checks `active` and `startsAt`/`endsAt`, but **does not check that the session date is today**. A leftover active QR from another day could still be marked if the clock is inside that session’s window.
- [`studentAttendanceContext`](api/src/lib/attendance.ts) uses `findFirst` for today, so a second session on the same day would be ignored or picked at random.
- Delete already cascades: `AttendanceRecord.session` is `onDelete: Cascade`. Admin already has ConfirmDialogs on the list and QR pages; copy will be made explicit.
- Reports/export already emit one column per session by **name** ([`attendanceRows`](api/src/modules/reports/routes.ts)). Same-day morning/afternoon would collide if names match; dashboard `findFirst` only shows one “today” session.

## Schema

New append-only migration (do not edit existing SQL):

- Drop `attendance_sessions_date_key`
- Add `@@unique([date, name])` so “Morning” can exist every day, but not twice on 16 Aug
- Keep `@@index([date])` for today lookups

Update [`mapPrismaError`](api/src/lib/prisma-errors.ts): compound unique → “A session with this name already exists on this date”.

## Mark and activate (server authority)

All checks in [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts) and activate in [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts). Client cannot bypass.

**Mark (`validateAndMark`)** — reject unless all of:

1. Session calendar date is **today (IST)** (`istDayBounds`)
2. `session.active === true`
3. `now` is inside `startsAt`–`endsAt` (and `qrExpiresAt`)

New error e.g. `NOT_TODAY` / “Attendance can only be marked for today’s session.”

**Activate** — same today check (cannot turn on a previous/other-day QR). Also `updateMany` `active: false` on every other session so only one QR is live.

**Student context** — load **all** of today’s sessions (`startsAt` asc). Pick:

1. The session that is **active and in window** (the markable one)
2. Else the next upcoming today
3. Else the last session today (closed)

`canScan` only for case 1 if that student has no record on **that** session. Morning present does not skip a live afternoon session.

**Quiz gate** — keep [`hasTodayAttendanceMarked`](api/src/lib/attendance.ts): any present record on a session dated today. Dashboard must use this helper, not `attendanceCtx.status === 'present'` ([`students/routes.ts`](api/src/modules/students/routes.ts) currently does the latter).

Admin may still **open/view** past sessions and present lists. They cannot activate or mark them.

```mermaid
flowchart TD
  scan[Student scans QR]
  token[Resolve session by token]
  today{Session date is today IST?}
  active{QR activated?}
  window{Now inside startsAt endsAt?}
  mark[Create attendance record]
  reject[Reject mark]
  scan --> token --> today
  today -->|no| reject
  today -->|yes| active
  active -->|no| reject
  active -->|yes| window
  window -->|no| reject
  window -->|yes| mark
```

## Delete and confirmation

No schema change: delete session already removes records, so reports/export drop those columns/counts.

Strengthen copy on:

- [`admin/src/pages/admin/attendance.tsx`](admin/src/pages/admin/attendance.tsx) (single + bulk)
- [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx)

State explicitly that **all present records for this session are deleted**, **reports and Excel/CSV will no longer include them**, and it **cannot be undone**. Keep ConfirmDialog (read + confirm).

## Reports and exports

- Export columns: `YYYY-MM-DD — {session.name}` (ordered by date, then `startsAt`) so morning/afternoon/evening on the same day stay distinct and map to evaluations.
- Overview / attendance donut: today’s **live** session if one exists, otherwise today’s sessions as a short named list; student `attendanceCount / sessionCount` already covers all sessions including multiple per day.
- Student home: “checked in for {session name}” when present on the **current** context session, not a blanket “today”.

## Out of scope

- Backfilling marks for past days
- Allowing two QRs active at once
- Changing geofence behavior
