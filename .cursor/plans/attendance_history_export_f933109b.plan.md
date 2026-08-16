---
name: Attendance history export
overview: Add a student My Attendance page for started/ended sessions (Present/Absent), and a per-session Excel/CSV export on the admin attendance pages that is allowed only when the session is deactivated and has at least one mark.
todos:
  - id: student-history-api
    content: "Add GET /api/attendance/history: started/ended sessions + this student's present/scannedAt"
    status: completed
  - id: student-history-page
    content: Student /attendance/history page plus Home and Profile links
    status: completed
  - id: admin-session-export-api
    content: Add GET /api/attendance/admin/:id/export with inactive + at-least-one-mark guards; all students Present/Absent
    status: completed
  - id: admin-session-export-ui
    content: Excel/CSV export controls on attendance list and QR page, disabled until rules pass
    status: completed
isProject: false
---

# Student attendance history and admin session export

Server remains the authority. Frontends only render and download.

## 1. Student: my attendance (started/ended sessions)

**API** — `GET /api/attendance/history` in [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts), `requireAuth` + `requireStudent`.

Logic in [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts):

- Load sessions with `startsAt <= now` (already started or ended). Hide future sessions.
- Order: `date desc`, then `startsAt desc`.
- Left-join this student’s `attendanceRecords` only (do not leak other students or QR tokens).
- Response:

```ts
{
  sessions: [{
    id, name, date, startsAt, endsAt,
    present: boolean,
    scannedAt: string | null
  }]
}
```

`present` is true if a record exists for this student on that session. Live sessions they have not marked yet show **Absent** (they can still scan from Home / `/attendance`).

**Student UI**

- New page [`student/src/pages/attendance-history.tsx`](student/src/pages/attendance-history.tsx) at `/attendance/history` (scan stays at `/attendance`). Lazy-load next to the existing attendance route in [`student/src/App.tsx`](student/src/App.tsx).
- Pattern: [`student/src/pages/quiz-list.tsx`](student/src/pages/quiz-list.tsx) — title, `useQuery`, `PageError` / `PageEmpty`, list grouped by date.
- Each row: session name, time window, badge **Present** (success) or **Absent** (outline). If present, show scan time.
- Do **not** add a fifth bottom tab.

Entry points:

- Home attendance card in [`student/src/pages/home.tsx`](student/src/pages/home.tsx): link “View all attendance”.
- Profile in [`student/src/pages/profile.tsx`](student/src/pages/profile.tsx): compact “Attendance” section mirroring quiz history (or a link to the new page).

```mermaid
flowchart LR
  home[Home card]
  profile[Profile]
  page[Attendance history page]
  api[GET /api/attendance/history]
  home --> page
  profile --> page
  page --> api
```

## 2. Admin: export this session in place

**API** — `GET /api/attendance/admin/:id/export?format=xlsx|csv` (admin auth).

Server checks (do not trust the UI):

1. Session exists, else 404.
2. `session.active === false`, else 409 (“Deactivate the session before exporting”).
3. At least one attendance record, else 400 (“No attendance marked for this session”).

Rows: **all registered students**, same shape as [`attendanceRows()`](api/src/modules/reports/routes.ts) but **one session column**:

- `name`, `email`, `group`
- `` `${istYmd(session.date)} — ${session.name}` `` → `Present` | `Absent`

Reuse the existing ExcelJS / csv-stringify write path from reports (extract a small helper in `api/` if it avoids duplicating the blob headers). Filename like `attendance-2026-08-16-Test-Evening.xlsx`. Leave the full reports matrix export unchanged.

**Admin UI** — enable only when `!session.active && session.presentCount >= 1`. Disabled control with a short tooltip: deactivate first, and at least one mark.

- List [`admin/src/pages/admin/attendance.tsx`](admin/src/pages/admin/attendance.tsx): Download action on table rows and mobile cards (Excel + CSV via existing Popover, not a new component).
- Session page [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx): Excel and CSV buttons next to Deactivate (same blob download pattern as [`admin/src/pages/admin/reports.tsx`](admin/src/pages/admin/reports.tsx)).

```mermaid
flowchart TD
  click[Admin Export]
  ui{active false and presentCount at least 1?}
  apiCheck[Server re-checks active and record count]
  file[xlsx or csv of all students]
  click --> ui
  ui -->|no| disabled[Button disabled]
  ui -->|yes| apiCheck
  apiCheck -->|fail| error[409 or 400]
  apiCheck -->|ok| file
```

## Out of scope

- Quiz attendance gate, QR scan flow, reports overview matrix.
- Schema/migrations (no new tables).
- Production-only UI: export is a normal admin action.
