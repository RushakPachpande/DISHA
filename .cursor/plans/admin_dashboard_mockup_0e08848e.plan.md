---
name: Admin dashboard mockup
overview: "Replace the admin landing dashboard at `/admin` with the management-reports layout from the mockup: day heading, date + group filters, eight KPI cards, two overall leaderboard tables, and export — without duplicating the shell chrome, mentor filter, or pending-evaluations card."
todos:
  - id: api-dashboard
    content: Expand GET /api/reports/dashboard with date/groupId, KPI aggregations, yesterday deltas, top-5 overall boards
    status: completed
  - id: api-export
    content: Add reports export type=dashboard (KPI + two leaderboard sheets)
    status: completed
  - id: kpi-ui
    content: Extend KpiCard for trends; rebuild dashboard.tsx layout (filters, 5+3 cards, tables, alert)
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for API restart + admin rebuild
    status: completed
isProject: false
---

# Admin dashboard (management reports layout)

Rebuild the **main content** of [`admin/src/pages/admin/dashboard.tsx`](admin/src/pages/admin/dashboard.tsx) to match the mockup. Leave [`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx) (sidebar, breadcrumb, theme, QR chip) and the existing **Reports** page unchanged. Do not add a second header with notifications/avatar.

Product choices already confirmed:
- **No mentor filter**
- **No Pending Evaluations card** (second KPI row is 3 cards, not 4)

```mermaid
flowchart LR
  UI["Dashboard page"]
  API["GET /api/reports/dashboard"]
  DB["Prisma aggregations"]
  LB["overallIndividual / overallGroup"]
  UI -->|"date, groupId"| API
  API --> DB
  API --> LB
  UI -->|"View All"| Boards["/admin/leaderboards"]
  UI -->|"Export"| Exp["GET /api/reports/export?type=dashboard"]
```

## Layout (admin only)

Keep using [`PageHeader`](admin/src/components/page-header.tsx), shadcn `Card` / `Select` / `Table` / `Alert`, Lucide icons, existing brand tokens (`primary`, `brand-green`, medal CSS vars). Do not copy the mock’s extra top bar.

1. **Title row:** `Dashboard` with subtitle `Management reports`.
2. **Context row:** large heading `Day {n} • {dd MMM yyyy}` (IST). Controls on the right:
   - Date: calendar/select labeled like `20 Aug 2026 (Day 4)`
   - Group: `All Groups` + active groups from `GET /api/groups/`
   - **Export Report** button (primary)
3. **KPI row 1** (5 cols from `xl` down to 1): Total students, New registration, Present, Absent, Attendance %.
4. **KPI row 2** (3 cols): Quiz participation, Avg quiz score, Activities completed.
5. **Leaderboards** (equal 2-col on `lg`): Group overall (top 5) | Individual overall (top 5), each with **View All** → `/admin/leaderboards`.
6. **Info** `Alert`: “All data is updated as per the configured scoring rules.” (avoid claiming “real-time” unless we poll; optional 30s refetch is enough if we keep it.)

Remove occupancy and “Today’s quiz” from this page. Group occupancy stays on Groups; quiz detail stays on Quizzes / Reports.

Extend [`KpiCard`](admin/src/components/kpi-card.tsx) with an optional **trend** (`delta`, `fromLabel`) using green/red text like the mock. Rank medals: reuse the gold/silver/bronze classes already in [`leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx) (extract a tiny `RankBadge` only if it stays DRY without a shared package — duplicate a 10-line helper in admin, do not add a cross-app package).

Student avatars: initials circle from `fullName` (same pattern as mock). No new avatar library.

Responsive: KPI grids stack; leaderboard tables use existing `ResponsiveRecordList` / `Table` pattern on small screens.

## Server: one dashboard payload

Expand **`GET /api/reports/dashboard`** in [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts). Query params (Zod):

- `date` — `YYYY-MM-DD` IST calendar day, default today (`istDayBounds`)
- `groupId` — optional UUID; when set, all student-scoped counts and both leaderboard snippets filter to that group

Admin-only, same as today. All rules stay on the API (no client-side scoring).

**Program day number:** `dayNumber = 1 + calendar days between programStart and selected date`, where `programStart` is the earliest IST date among attendance sessions, quizzes (`scheduledDate`), and activities (`activityDate`). If none exist, `dayNumber = 1`.

**Student scope:** `realStudentWhere` plus `groupId` when filtered. Ghosts excluded.

| Card | Definition |
|------|------------|
| Total students | Count in scope. Hint: `Registered in program` (no separate “expected” setting). |
| New registration | `createdAt` in selected IST day. Hint: `Today (dd MMM)` / selected day. |
| Present | Distinct students with a **present** record on **any** session that day. |
| Absent | `max(0, totalStudents - present)`. |
| Attendance % | `round(present / totalStudents * 100)` when there is at least one session that day; otherwise `null`. |
| Quiz participation | Unique students with a submitted/auto-submitted attempt on a quiz **scheduled that day** / total students. Show `completed / total` in the hint. |
| Avg quiz score | Mean of `score / maxScore` as % over those submitted attempts. |
| Activities completed | For activities with `activityDate` on that day (non-draft): scored entities / eligible entities (individual scores vs students in scope; group scores vs applicable groups in scope). |

**Yesterday deltas** (same `groupId`, previous IST day) for: present, absent, attendance %, avg quiz score, activities completed. Return `{ value, delta, direction }` so the UI does not invent trends. Omit trend when the previous day has no comparable event (no session / no quiz / no activity).

**Leaderboards (overall, not daily):** top 5 from existing `overallIndividual()` / `overallGroup()` in [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts), optionally filtered by `groupId`. Rank numbers stay **global** ranks even when filtered (so rank 4 can appear first in a group filter). Columns: Group — rank, name, members, total score; Individual — rank, name, group, total score.

Keep unused current fields (`occupancy`, `profileCompletion`) **out** of the new contract; this endpoint is only consumed by the admin dashboard.

## Export

Add export `type=dashboard` on [`GET /api/reports/export`](api/src/modules/reports/routes.ts) with the same `date` and `groupId`. One workbook (or CSV): KPI sheet + group top 5 + individual top 5. Reuse `sendTabularExport()`. Button uses existing blob download helper in [`admin/src/lib/reports-export.ts`](admin/src/lib/reports-export.ts).

## Empty / edge states

- No session that day: present/absent/attendance show `—`, not `0%`.
- No quiz that day: quiz cards `—`.
- No activity that day: activities `—`.
- Empty leaderboard: table empty state, not fake mock names.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull, API restart, admin rebuild. No new env vars, no Prisma migration.

## Out of scope

- Sidebar, logo, notification bell, mock user chip
- Mentor dropdown
- Pending evaluations card
- Changing `/admin/reports` tabs or existing export types
- Shared monorepo packages
