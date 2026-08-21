---
name: Dashboard filter timeline
overview: Replace the dashboard date picker with a Filter Timeline popover (Yesterday, Last 7 days, Last 30 days, Custom). KPIs aggregate over the selected IST date range; trends compare the previous equal-length window. Leaderboards stay overall.
todos:
  - id: api-range
    content: Change dashboard + export to from/to range aggregation and previous-window trends
    status: completed
  - id: filter-ui
    content: Add Filter Timeline popover and wire dashboard/export; relabel Today cards
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for API restart + admin rebuild
    status: completed
isProject: false
---

# Dashboard filter timeline

Replace the outline **DatePicker** on [`admin/src/pages/admin/dashboard.tsx`](admin/src/pages/admin/dashboard.tsx) with a **Filter Timeline** popover matching the mock (layout and behavior; use existing brand `primary`, not purple). Group select and Export stay as they are.

## Trigger

Same outline button size (`sm:w-56`): calendar icon + applied label, e.g. `Yesterday`, `Last 7 days`, `Last 30 days`, or `12 Aug – 21 Aug 2026` for Custom.

Default applied range: **Last 7 days** (today IST inclusive: `today-6` … `today`). Changes apply only on **Apply** (draft vs applied state).

## Popover UI

New [`admin/src/components/filter-timeline.tsx`](admin/src/components/filter-timeline.tsx) using existing shadcn `Popover`, `RadioGroup`, `DatePicker`, `Button`.

- Header: centered **Filter Timeline**
- Radios: Yesterday, Last 7 days, Last 30 days, Custom
- Custom only: note *In custom timeline, you can access data for last 3 months*, then From Date / To Date (existing `DatePicker`)
- Footer right: **Reset** (draft back to Last 7 days) and **Apply** (validate, commit, close)

Custom rules (client + server): `from <= to`, neither after today IST, span at most 92 days, from not before today-minus-3-months. Disable Apply until valid. Hide/disable From/To unless Custom is selected.

## KPI aggregation (API)

[`GET /api/reports/dashboard`](api/src/modules/reports/routes.ts) and export `type=dashboard` take **`from` + `to`** (`YYYY-MM-DD`, inclusive IST) instead of a single `date`. Preset names stay client-only.

If params omitted, server defaults to last 7 IST days. If legacy `date` is sent alone, treat as `from = to = date`.

Update [`api/src/lib/dashboard-reports.ts`](api/src/lib/dashboard-reports.ts):

| Card | Over `[from, to]` |
|------|-------------------|
| Total students | Unchanged (current roster in group scope) |
| New registration | `createdAt` in the IST instant span |
| Present | Distinct students present on **any** session in the range |
| Absent | `max(0, total - present)` |
| Attendance % | present/total if any session in range; else `null` (`—`) |
| Quiz participation | Unique submitters on quizzes **scheduled** in range / total |
| Avg quiz score | Mean `score/maxScore` of those attempts |
| Activities completed | Non-draft activities with `activityDate` in range; scored/eligible as today |

**Trends:** previous window of the **same length** immediately before `from` (e.g. last 7 days vs the 7 days before that). Omit trend when the previous window has no comparable event (no session / quiz / activity).

**Leaderboards:** still overall top 5 (not date-scoped).

Relabel UI copy that says Today: **Present**, **Absent**, **Avg Quiz Score**. New-registration hint: the applied range label (not “Today (date)”).

Payload can drop unused `dayNumber` or keep it unused; do not show it.

Export query: same `from`/`to` (+ `groupId`).

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): API restart + admin rebuild. No env vars, no migration.
