---
name: Day-wise attendance dialog
overview: "Clicking a student on the Attendance Report table opens a dialog with one row per calendar day from induction start through today: P/A, N/A before registration, and Sundays labeled Off unless that Sunday had a session."
todos:
  - id: api-history
    content: Add studentDayHistoryRows + GET /api/reports/attendance/:studentId (induction start–today, Sunday Off unless session, NR before registration)
    status: completed
  - id: ui-dialog
    content: Clickable Attendance Report rows/cards open day-wise dialog with P/A/N/A/Sunday table
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md (API restart + admin rebuild)
    status: completed
isProject: false
---

# Day-wise attendance dialog

Keep the existing Attendance Report table. Row (and mobile card) click opens a shadcn Dialog titled with the student name. Fetch history on open so the list payload stays small.

```mermaid
flowchart TD
  click[Click student row]
  api["GET /api/reports/attendance/:studentId"]
  math[attendance-report-math day list]
  dlg[Dialog table newest first]
  click --> api
  api --> math
  math --> dlg
```

## Day rules (server)

Reuse [`overallAttendanceRange`](api/src/lib/attendance-report-math.ts) and [`dayAttendanceMark`](api/src/lib/attendance-report-math.ts): induction start (settings, else first session) through **today** (capped at induction end). One row per **calendar day**, newest first.

| Day | Status |
|-----|--------|
| Session day, registered, present any session | P |
| Session day, registered, not present | A |
| Session day, before `createdAt` IST date | N/A (same as last-4 `NR`) |
| Sunday, no session | Sunday (Off) — muted row, no P/A |
| Sunday **with** a session | P / A / N/A as usual |
| Weekday, no session | — |

Relative labels: first row `Today`, second `Yesterday` when those YMDs match IST today / today−1.

Add a small pure helper (e.g. `studentDayHistoryRows`) in [`api/src/lib/attendance-report-math.ts`](api/src/lib/attendance-report-math.ts) plus tests in [`api/src/lib/attendance-report.test.ts`](api/src/lib/attendance-report.test.ts). Put `isSundayYmd` next to it (UTC Sunday via `istDateOnly`, same as [`group-daily-performance.ts`](api/src/lib/group-daily-performance.ts)) — do **not** skip Sundays like the heatmap.

## API

`GET /api/reports/attendance/:studentId` (admin/chairman) in [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts).

`loadAttendanceStudentHistory` in [`api/src/lib/attendance-report.ts`](api/src/lib/attendance-report.ts): real student or 404; load program window + sessions in range; present-any-session per IST day; return `{ studentId, name, groupName, registeredAt, days: [{ ymd, label, weekday, relative, isSunday, hasSession, mark }] }`. `mark`: `'P' | 'A' | 'NR' | 'sunday' | null`.

No Prisma migration.

## Admin UI

In [`admin/src/pages/admin/reports-attendance-tab.tsx`](admin/src/pages/admin/reports-attendance-tab.tsx) (or a tiny sibling component):

- `cursor-pointer` on `TableRow` and `RecordCard`; ignore clicks on interactive children (none today).
- Dialog: Date, Day, Status. Pills already used on the page (Present/Absent). N/A muted. Sunday Off muted. Scroll inside the dialog if the list is long (`max-h` + overflow).
- Loading/error in the dialog. Same P/A/N/A meaning as Last 4 Days.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull, API restart, admin rebuild. No env.

## Verify

- `npx tsc --noEmit` in `api/` and `admin/`
- Do not start or kill 3001/5173/5174 unless this chat started them
