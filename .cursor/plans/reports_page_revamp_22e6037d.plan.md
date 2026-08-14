---
name: Reports page revamp
overview: Rebuild the admin Reports page to match the reference dashboard layout (underline tabs, KPI row, filter bar, left chart stack + tall student table, activity + export), wiring real overview/export filters and using honest stubs only where the product has no data (Late, notifications).
todos:
  - id: api-overview-filters
    content: Extend GET /api/reports/overview with from/to/groupId/specializationId, trends, 4-way attendance, avgScore, activity, members/capacity
    status: pending
  - id: api-export-filters
    content: Pass the same filters through GET /api/reports/export so downloads match the UI
    status: pending
  - id: reports-overview-ui
    content: "Rebuild Reports overview: underline tabs, header export, filter bar, left stack + tall student table, activity + export, footer"
    status: pending
  - id: reports-detail-tabs
    content: Restyle Student/Group/Attendance/Quiz tabs to match filters + richer tables and exports
    status: pending
  - id: verify-tsc
    content: tsc --noEmit in api and admin; no leftover 3000/5173/5174 listeners
    status: pending
isProject: false
---

# Reports page revamp (match reference)

Reference: [reference-images/Reports page.png](reference-images/Reports%20page.png). Current UI lives in [admin/src/pages/admin/reports.tsx](admin/src/pages/admin/reports.tsx) and [api/src/modules/reports/routes.ts](api/src/modules/reports/routes.ts).

Do **not** restyle the global sidebar, add a notification bell, or introduce a chart library / shared package. Keep server authority; admin stays presentation-only.

```mermaid
flowchart LR
  filters[Group Spec DateRange]
  overview[GET reports overview]
  exportApi[GET reports export]
  ui[Reports dashboard]
  filters --> overview
  filters --> exportApi
  overview --> ui
  exportApi --> ui
```

## Layout to match

Overview becomes an asymmetric dashboard, not a 2x2 equal grid:

- Header: title + subtitle; right side date range + primary **Export** dropdown (existing `DropdownMenu`)
- Underline tabs (page-local, do not change [admin/src/components/ui/tabs.tsx](admin/src/components/ui/tabs.tsx)): Overview | Student Report | Group Report | Attendance Report | Quiz Report
- 5 KPI cards
- Filter bar: Group, PGDM Specialization, Date Range, Reset (same state as the header date range)
- **Left column** (stacked): Attendance donut, Quiz bar chart, Top groups
- **Right column**: tall Student Summary table (search, medals, attendance bars, pagination)
- Bottom row: Recent Activity | Export Reports
- Page footer: `© 2026 ASM PGDM Induction Platform` + `Version` from [admin/package.json](admin/package.json) (`0.1.0`)

On `md` and below, stack the columns. Reuse existing Card/Table/Select/Button/Skeleton/`AdminPagination`. Initials circles instead of photos. No layout.tsx changes.

## API: filters, trends, activity (no schema change)

Extend `GET /api/reports/overview` with `from`, `to`, `groupId`, `specializationId`. Refetch when filters change.

Return additions (keep existing fields that already work):

- **KPIs for the filtered student set and date range**
  - Registered count
  - Period attendance % = present records / (filtered students × sessions in range)
  - Authoritative quiz attempts in range
  - Top individual: highest single authoritative attempt as `score / maxScore` (mockup “96 / 100”), plus name
  - Top group: overall group score + name (unchanged source: `overallGroup()`)
  - Optional `trendPct` per KPI vs the previous equal-length window; omit/`null` when previous period has no data (UI shows “—” — never invent +100%)
- **Attendance donut** (latest session in range, or latest overall if range empty)
  - `present` = records
  - `late` = **always 0** (enum is only `present`; show the legend slice so the chart matches)
  - If session still open: `unmarked` = registered − present, `absent` = 0
  - If session ended: `absent` = registered − present, `unmarked` = 0
- **Students**: add `avgScore` from authoritative attempts; keep attendance fraction, quiz count, total score, rank
- **Top groups**: include `members` / `capacity` like the mockup “8/8 Members”
- **`activity`**: synthesize last ~8 events from existing rows (quiz published/closed, attendance session created, recent submissions). No audit table. Empty array is fine.
- Quiz series: still published/closed quizzes in range, labeled by quiz name (not fake “Day 1–5”)

Extend `GET /api/reports/export` with the same filter query params so the footer note “All exports include applied filters” is true. Reuse `/api/groups/all` and `/api/specializations/all` for dropdowns (already used on Students).

Default date range: last 7 days through today. Reset restores that plus Group/Spec = All.

## UI details (real data + honest stubs)

**KPI cards** — icon tiles like the mockup (users / calendar / clipboard / trophy / group). Show `trendPct` in green/red only when the API sends a number.

**Donut** — 4 SVG segments (green present, red absent, amber late, gray unmarked). Center: period/session present %. Late stays 0.

**Bar chart** — inline SVG with 0–100% axis, value labels, rounded bars (`bg-primary`). Empty state if no quizzes.

**Student table** — columns: Student (initials + name + email), Group, Attendance (`n/n` + % + CSS bar), Quiz Attempts, Avg Score, Total Score, Rank (gold/silver/bronze for 1–3 via Lucide). Search is client-side on the loaded overview rows; paginate with [admin/src/components/admin-pagination.tsx](admin/src/components/admin-pagination.tsx).

**Top groups** — ranked rows + “View Group Report” switches to the Groups tab.

**Recent Activity** — timeline from `activity`. “View All Activity” is a stub (disabled or expands the same list). No notifications page.

**Export card** — four rows (Student / Group / Attendance / Quiz) with Excel (green-tint) and CSV (blue-tint) buttons; header Export dropdown offers the same actions.

**Other tabs** — same filter bar + matching full table (or attendance donut + session note) + Excel/CSV. No fake matrices beyond what export already builds.

## Out of scope

- Dark navy sidebar, notification bell, profile avatars, Late as a real status, new Prisma models/migrations
- Recharts or other chart packages
- Changing scoring, password rules, or Students/Dashboard pages

## Verify

- `npx tsc --noEmit` in `api/` and `admin/`
- Do not leave listeners on 3000 / 5173 / 5174
