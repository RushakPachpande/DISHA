---
name: Attendance Report Revamp
overview: Replace the current Attendance Report tab (donut + matrix copy) with a day-aware layout matching the mock, while keeping the shared Reports From–To timeline. “Today” KPIs, group summary, and exception lists use the range end (`to`); overall % and session counts use the full From–To range.
todos:
  - id: api-attendance-report
    content: Add GET /api/reports/attendance + loadAttendanceReport (To-day present-any-session, range session %, previousWindow trends, groups/exceptions/last4) and attendance-report workbook/CSV
    status: completed
  - id: ui-attendance-tab
    content: "Replace Attendance tab: reports-attendance-tab.tsx KPIs, group summary, exceptions, paginated table, dual export; wire Export Report type"
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md (API restart + admin rebuild)
    status: completed
isProject: false
---

# Attendance Report tab revamp

Keep `/admin/reports` and the existing Attendance Report tab. Do **not** add a Reports sidebar submenu (Quiz / Activity / Daily Induction / etc. stay out of scope). Shared chrome stays: [`FilterTimeline`](admin/src/components/filter-timeline.tsx) + group filter + tab title/crumb + **Export Report**.

```mermaid
flowchart TD
  filters[FromTo Group Status Search]
  api["GET /api/reports/attendance"]
  toDay["To-day unique present any session"]
  rangeSess["Present counts across sessions in From-To"]
  prev["previousWindow same as dashboard"]
  ui[Attendance Report tab]
  xlsx[Export Report workbook]
  csv[Export Table CSV]
  filters --> api
  api --> toDay
  api --> rangeSess
  api --> prev
  api --> ui
  api --> xlsx
  ui --> csv
```

## Product mapping (mock → this app)

**Date control:** keep the shared From–To picker (not a Day-N dropdown). All “today / selected day” numbers use **`to`** (IST). Header can show `displayTo` (and optional Day N = calendar days from the program’s first attendance-session date).

**Day present rule:** a student is **Present on a calendar day** if they have `status: present` on **at least one** session whose `date` is that IST day. Otherwise they are **Absent** in KPIs, group table, exception list, and the Status pill. No Present/Absent/Yet-to-mark third pill.

**Yet to Mark (KPI only):** roster students with **no** `AttendanceRecord` (present or absent) on **any** session on `to`. This set is a subset of Absent. If `to` has **no sessions**, Present / Absent / Attendance % / Yet to Mark are `null` (`—`), exception lists empty.

**Unmarked vs explicit absent:** both count as Absent for Status. Yet to Mark only counts unmarked.

| Card | Meaning |
|------|---------|
| Total Students | Registered as of `to` (incl. inactive; exclude ghost) — same roster as Student Report |
| New Registration | `createdAt` on the **`to` calendar day** (not the full From–To span) |
| Present Today | Unique students present on `to` |
| Absent Today | Roster − Present Today |
| Attendance % | Present Today / Total Students |
| Yet to Mark | No record on any `to` session |

**Trends:** Present / Absent / Attendance % compare the same **To-day snapshot** on `previousWindow(from, to)`’s end date (`prev.to`), same helper as dashboard ([`previousWindow`](api/src/lib/dashboard-reports.ts)). Reuse [`KpiCard`](admin/src/components/kpi-card.tsx) with `invertTrend` on Absent and on Attendance % when the % falls. Copy stays “from previous period”.

**Group Attendance Summary:** one row per active group (honour shared `groupId`). Columns: Rank, Group, Total Students (roster as of `to`), Present, Absent, Attendance % — all **To-day**. Rank by attendance % desc, then name. Color % with existing tones: ≥90 green, ≥75 warning, else destructive.

**Exceptions:**
- **Absent Today:** not present on `to` (name + group). Cap display (e.g. 20) with count in the heading; full list in export.
- **Attendance Below 75%:** overall % from **sessions in From–To** (same math as Student Report: present-session count / session count). `to` does not change this list except via the shared range.

**Student table** titled `Student Attendance` with range/`to` in the subtitle:
- Sr. No., Name, Group, Registration date (IST), Attendance Status (To-day Present/Absent pills), Attendance % (Overall, range sessions), Days Present / Days Absent (**session** counts in range despite the mock label), Last 4 Days.
- **Last 4 Days:** always the 4 IST calendar days **ending today**, ignoring the picker. Circle **P** if any present that day, **A** if that day had sessions and they were not present, **—** if that day had no sessions.
- Search (name/email), Status filter All / Present / Absent (**To-day**), sortable, [`AdminPagination`](admin/src/components/admin-pagination.tsx) 10/20/50, mobile [`ResponsiveRecordList`](admin/src/components/responsive-record-list.tsx).
- No extra Filters dialog, no mentor filter, no configure-columns, no footer scoring banner.

**Exports**
- **Export Report:** new workbook `type=attendance-report` — sheets: KPIs, Groups, Absent today, Below 75%, Students (filtered, all rows not the page). Optionally keep a **Session matrix** sheet using existing [`attendanceRows`](api/src/modules/reports/routes.ts) so Overview’s matrix download is not the only path.
- **Export Table:** CSV of the same filtered student rows.
- Header **Export Report** for this tab switches from current `attendance` matrix to `attendance-report`. Overview can still offer the old matrix type.

## API

Add `GET /api/reports/attendance` (admin) in [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts). Implement `loadAttendanceReport` in a sibling of [`api/src/lib/student-report.ts`](api/src/lib/student-report.ts) (e.g. `api/src/lib/attendance-report.ts`). Reuse `resolveDashboardRange`, `parseDashboardGroupId`, `registeredScope`, `inclusiveDbBounds` / `ymdDayBounds`, `previousWindow` (export it if still private), `realStudentWhere`.

Payload sketch:
- `from`, `to`, `displayFrom`, `displayTo`, `groupId`, `hasSessionsOnTo`
- `kpis` + optional `trends` for present/absent/pct
- `groups[]` with To-day counts and rank
- `absentToday[]`, `below75[]`
- `students[]`: id, name, group, registeredAt, statusToday, unmarkedOnTo, presentSessions, sessionCount, attendancePct, last4 `('P'|'A'|null)[]`
- `last4Days`: `{ ymd, label }[]` ending today

Query: `from`, `to`, `groupId`, `attendanceStatus` (`all` | `present` | `absent`), optional `q` (export only; UI may filter client-side like Student Report).

No Prisma migration.

## Admin UI

Split like Student Report:
- [`admin/src/pages/admin/reports.tsx`](admin/src/pages/admin/reports.tsx) — swap Attendance `TabsContent` to a new tab component; point this tab’s Export Report at `attendance-report`.
- New [`admin/src/pages/admin/reports-attendance-tab.tsx`](admin/src/pages/admin/reports-attendance-tab.tsx) — KPIs, two-column group table + exceptions, student table/search/status/pagination/Export Table.

Reuse shadcn Table/Select/Input/Button, `KpiCard`, `SortableHead`, `downloadReportExport`. No new chart library. Drop the Attendance donut on this tab.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull, API restart, admin rebuild. No env, no migrate.

## Verify

- `npx tsc --noEmit` in `api/` and `admin/`
- Do not start or kill 3001/5173/5174 unless this chat started them
