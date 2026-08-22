---
name: Student Reports Revamp
overview: Rebuild the admin Reports page to the mock’s layout (header, shared From–To timeline, KPI row, filter bar, paginated table, dual exports), starting with a real Student Report. Other tabs get the same chrome and filtered data; ranking and KPIs reuse dashboard as-of-To math with no previous-period deltas.
todos:
  - id: api-student-report
    content: Add GET /api/reports/student + loadStudentReport (dashboard KPI reuse, as-of-To ranks, mentor/status filters) and student-report workbook/CSV export
    status: completed
  - id: api-overview-range
    content: Pass from/to/groupId through overview and through students/groups/attendance/quizzes exports so other tabs match the timeline
    status: completed
  - id: ui-reports-chrome
    content: "Split reports.tsx: shared FilterTimeline header, renamed tabs, Student Report KPIs/table/pagination/dual export"
    status: completed
  - id: ui-other-tabs
    content: Restyle Group/Attendance/Quiz tabs to the same chrome; wire filtered overview
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md (API restart + admin rebuild)
    status: completed
isProject: false
---

# Reports page: Student Report first

The mock’s single-day “Today” and Rank vs Yesterday are **not** in scope. Student Report uses the same **From–To** clock as [dashboard](admin/src/pages/admin/dashboard.tsx): events inside `[from, to]`, roster and overall scores **cumulative through To**. No vs-yesterday on cards or ranks.

Keep the existing Reports route (`/admin/reports`) and tabs. Do **not** implement the dedicated Quiz Report spec ([Student_Quiz_Report_Implementation_Spec.md](Student_Quiz_Report_Implementation_Spec.md)) in this pass.

```mermaid
flowchart TD
  filters[FromTo Group Mentor Status Search]
  api["GET /api/reports/student"]
  dash["loadDashboard KPI helpers"]
  asOf["overallIndividualAsOf through To"]
  ui[Student Report tab]
  xlsx[Export Report workbook]
  csv[Export Table CSV]
  filters --> api
  api --> dash
  api --> asOf
  api --> ui
  api --> xlsx
  ui --> csv
```

## Product mapping (mock → this app)

**Page chrome (all tabs)** in [admin/src/pages/admin/reports.tsx](admin/src/pages/admin/reports.tsx):

- Title per tab: Overview / Student Report / Group Report / Attendance Report / Quiz Report.
- Subtitle as breadcrumb text (`Reports > Student Report`). Layout header crumb stays “Reports”.
- Right: read-only range chip from `FilterTimeline` (`13 Aug – 20 Aug`) + **Export Report** (tab-specific xlsx).
- Tabs renamed: Overview | Student Report | Group Report | Attendance Report | Quiz Report.
- Shared page state: `FilterTimeline` (default today, same as dashboard), `groupId`. Reset on Student Report also clears mentor/status/search.

**Student Report KPIs** (same formulas as [loadDashboard](api/src/lib/dashboard-reports.ts), including optional `groupId` + new `mentorId`):

| Card | Meaning |
|------|---------|
| Total Students | Registered as of To (incl. inactive; exclude ghost) |
| New Registrations | `createdAt` in `[from, to]` |
| Present / Absent / Attendance % | Dashboard snapshot: avg unique present per day-with-sessions vs roster as of To |
| Quiz Participation % | Present students in range who submitted an in-range quiz |

No trend lines. Use existing [KpiCard](admin/src/components/kpi-card.tsx) + Lucide icons. Drop “Today” from labels unless `from === to`.

**Filters (Student Report)**

- Date: existing `FilterTimeline` (not a Day-N dropdown).
- Group: `/api/groups/` (All Groups).
- Mentor: unique `group.mentor` (All Mentors). Filter students by `group.mentorId`.
- Registration status: All / New in range / Existing (created before From).
- Attendance status: All / Present in range (any present record in range) / Absent in range (roster as of To, zero present in range). Disabled when there are no sessions in range.
- Search: name/email (client-side on loaded rows).
- Reset: today range + All + empty search.

**Table** — Student Summary (`N` after filters), sortable, [AdminPagination](admin/src/components/admin-pagination.tsx) (10/20/50):

- Sr. No. (page-aware), Name, Group (primary color), Mentor, Registration date (IST), Attendance % (sessions **in range**; color ≥90 / ≥70 / else), Quiz score (**sum of authoritative in-range quiz scores**; `—` if none), Overall Score, Rank.
- Overall Score + Rank: [overallIndividualAsOf](api/src/lib/leaderboard.ts) through To (program-wide rank, then filter rows). Same scoring as dashboard, not all-time `overallIndividual()`.
- Drop Rank vs Yesterday and “Today’s Quiz Score” wording → **Quiz score** (in range).
- Mobile: existing `ResponsiveRecordList` cards.

**Exports**

- **Export Report**: new `type=student-report` workbook via existing [sendWorkbookExport](api/src/lib/tabular-export.ts) — KPI sheet + full **filtered** student table (not the current page). Query: `from`, `to`, `groupId`, `mentorId`, registration/attendance status.
- **Export Table**: CSV of the same filtered student rows.
- Overview keeps the current multi-type Excel/CSV list; pass `from`/`to`/`groupId` into `GET /api/reports/export` where the row builders can honor them without breaking unfiltered types (students/groups/attendance/quizzes at least).

Search/status stay UI-only for table view; export query repeats those params so downloads match the table.

## API

Add `GET /api/reports/student` (admin) in [api/src/modules/reports/routes.ts](api/src/modules/reports/routes.ts). Implement `loadStudentReport` next to dashboard helpers (prefer [api/src/lib/dashboard-reports.ts](api/src/lib/dashboard-reports.ts) or a sibling `student-report.ts` if the file would get too large). Reuse `resolveDashboardRange`, `parseDashboardGroupId`, `attendanceSnapshot`, `quizSnapshot`, roster cutoffs, `realStudentWhere`.

Payload sketch:

- `from`, `to`, `displayFrom`, `displayTo`
- `kpis` aligned with dashboard subset
- `students[]`: id, name, email, groupId/name, mentorId/name, registeredAt, attendancePresent, attendanceSessions, attendancePct, periodQuizScore, overallScore, overallTotal, rank
- `mentors[]` for the dropdown

Extend `GET /api/reports/overview` with the same `from`/`to`/`groupId` so Overview is not all-time while Student Report is filtered. Quiz series and attendance donut use the range. Top groups / student preview ranks use as-of To (not cached all-time boards).

No Prisma migration.

## Admin UI structure

[reports.tsx](admin/src/pages/admin/reports.tsx) is already large. Split:

- `admin/src/pages/admin/reports.tsx` — header, shared timeline/group, tabs
- `admin/src/pages/admin/reports-student-tab.tsx` — student filters, KPIs, table, pagination
- Small restyles for groups / attendance / quizzes tabs in place (same card, pagination, Export Table)

Reuse shadcn Table/Select/Input/Button, `SortableHead`, `downloadReportExport`. Do not add a chart library or change [layout.tsx](admin/src/pages/admin/layout.tsx) beyond what already exists.

## Other tabs this pass (chrome + honesty, not new products)

- **Overview**: same header/timeline; existing donut + quiz bars + top groups + 12-row preview; KPIs from filtered overview.
- **Group Report**: as-of-To group score/total/%/rank (same as dashboard group board, full list not top 5), members, mentor; pagination; export.
- **Attendance Report**: range donut + copy; Excel/CSV matrix **sessions in range** (extend `attendanceRows` with from/to).
- **Quiz Report tab**: in-range quiz series table (click still opens hall display). Dedicated `/admin/reports/quiz/:id` stays a later spec.

## Deploy

Append [deploy/CHANGES.md](deploy/CHANGES.md): pull, API restart, admin rebuild. No env, no migrate.

## Verify

- `npx tsc --noEmit` in `api/` and `admin/`
- Do not start or kill 3001/5173/5174 unless this chat started them
