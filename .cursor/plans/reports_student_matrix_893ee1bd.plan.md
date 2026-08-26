---
name: Reports Student Matrix
overview: Remove Overview / Group Report / Quiz Report tabs; rebuild Student Report’s summary table to match Group Detail columns (plus Group) by averaging existing daily score rows over the from–to timeline; add a row-click day-wise performance dialog.
todos:
  - id: remove-tabs
    content: Remove Overview / Group Report / Quiz Report from nav + reports.tsx; default to Student Report
    status: completed
  - id: api-aggregate
    content: Rewrite student report loader to range-average StudentDailyPerformance (+ export columns)
    status: completed
  - id: student-table-ui
    content: Rebuild Student Summary table columns to match Group Detail + Group
    status: completed
  - id: row-dialog
    content: Add StudentPerformanceHistoryDialog + row/card click wiring + history API
    status: completed
  - id: deploy-screenshots
    content: Update deploy/CHANGES.md and screenshot routes for removed tabs
    status: completed
isProject: false
---

# Reports cleanup + Student Report matrix table

## Decisions (locked in)

- **Date scope:** Keep Student Report’s existing from–to timeline. Map Group Detail columns by **averaging** each student’s persisted daily metrics over reportable days in that range (reuse `ensureDailyScoresForDates`, `metricCell`, `mean`/`round1`, `scoreStatus`, `assignRanks` from [`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts) / [`api/src/lib/daily-group-score.ts`](api/src/lib/daily-group-score.ts)).
- **Row dialog:** Not attendance history. New **Student day-wise performance** dialog (same open/close UX as Attendance): for the selected student + current from–to, list each reportable day with Attendance / Reflection / Quiz / Activity / Total / Status — the natural drill-down for a range-averaged matrix row.

## 1. Remove Overview, Group Report, Quiz Report

**Nav / default**

- [`admin/src/components/reports-tabs-nav.tsx`](admin/src/components/reports-tabs-nav.tsx): drop `overview`, `groups`, `quizzes`; keep Students, Attendance, Group Matrix; bare `/admin/reports` → Student Report (`?tab=students` or default parse).
- [`admin/src/pages/admin/reports.tsx`](admin/src/pages/admin/reports.tsx): strip Overview / Groups / Quizzes `TabsContent`, overview query, Overview-only helpers/export card; default tab `students`; keep shell (timeline, group filter, Students + Attendance tabs).
- Delete [`admin/src/components/reports-overview-grid.tsx`](admin/src/components/reports-overview-grid.tsx) if unused.
- Clean `reports-overview` query invalidations elsewhere if present; update screenshot routes that hit removed tabs.

**API:** Leave `GET /api/reports/overview` in place for now (no admin caller after UI removal); no VPS-only deploy note required beyond admin rebuild when shipping frontend.

Remaining tabs: **Student Report | Attendance Report | Group Matrix**.

## 2. Student Summary table = Group Detail + Group

**Target columns**

`Rank | Student | Group | Attendance % | Reflection % | Quiz | Activity | Total % | Status`

Same cell formatting as Group Detail (`formatMetric` / marks `x / y` when valued / `StatusBadge`) from [`admin/src/components/group-matrix-calc-info.tsx`](admin/src/components/group-matrix-calc-info.tsx).

**API — reshape [`api/src/lib/student-report.ts`](api/src/lib/student-report.ts) (or add a focused loader called from the same route)**

```mermaid
flowchart LR
  timeline[from_to timeline] --> reportable[Intersect reportable YMDs]
  reportable --> ensure[ensureDailyScoresForDates]
  ensure --> rows[StudentDailyPerformance in range]
  rows --> agg[Mean per component + assignRanks]
  agg --> payload[Student report payload]
```

Aggregation rules (per student, days in `[from, to]` ∩ reportable):

| Column | Rule |
|--------|------|
| Attendance / Reflection / Quiz / Total % | Mean of days where that component is applicable and not pending; else `na` / `pending` via `metricCell` |
| Activity | Mean of non-pending applicable days; all pending → pending; none applicable → N/A |
| Quiz / Activity marks | Sum marks / sum max across valued days (display like Group Detail) |
| Status | `scoreStatus` on range-average total |
| Rank | `assignRanks` across all students on that average total |
| Group | Current group name (join student → group); unassigned → `—` |

Filters kept on the tab: search, group, mentor (registration/attendance filters tied to old row shape are removed or only kept if still trivial). Timeline + export stay on the reports shell.

Update `student-report` export column set to match the new table. Optionally add `GroupMatrixCalcInfo` on the Student tab so weighting rules stay discoverable.

**UI — [`admin/src/pages/admin/reports-student-tab.tsx`](admin/src/pages/admin/reports-student-tab.tsx)**

- Replace column defs / row type with matrix-shaped payload.
- Reuse `formatMetric`, `StatusBadge`, marks labeling pattern from [`admin/src/pages/admin/reports-group-detail.tsx`](admin/src/pages/admin/reports-group-detail.tsx).
- Keep `ResponsiveRecordList` + sort + pagination.

## 3. Row-click dialog (suggested design)

**`StudentPerformanceHistoryDialog`** (new component under `admin/src/components/`)

- Trigger: `cursor-pointer` on table row + mobile `RecordCard` `onClick` (copy Attendance pattern in [`admin/src/pages/admin/reports-attendance-tab.tsx`](admin/src/pages/admin/reports-attendance-tab.tsx)).
- Props: `studentId`, `fallbackName`, `from`, `to`, `onClose`.
- Fetch: extend `GET /api/reports/student?studentId=&from=&to=` (or dedicated history endpoint) returning day rows from `StudentDailyPerformance` for that student in range — same metric cells as the summary columns.
- Dialog body: scrollable table **Date | Attendance % | Reflection % | Quiz | Activity | Total % | Status**; header shows name + group (mirrors Attendance dialog chrome).

## 4. Deploy / docs

- Append [`deploy/CHANGES.md`](deploy/CHANGES.md): admin rebuild + API restart (student report payload + export change).
- Update screenshot routes if they reference Overview / Groups / Quizzes.
