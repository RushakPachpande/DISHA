---
name: Dashboard daywise trend
overview: "Remove the Student Score Trend from the Student Report dialog, then add a Dashboard \"Day-wise Trend\" section (below leaderboards, above the heatmap) matching the screenshot: five independent metric lines with Group + date-range filters, backed by the same daily performance data as Group Matrix."
todos:
  - id: remove-student-trend
    content: Remove StudentScoreTrend from history dialog; delete component; optional API field cleanup
    status: completed
  - id: api-daywise-trend
    content: Add loadDaywisePerformanceTrend + GET /api/reports/dashboard/daywise-trend using GroupDailyPerformance + reportable-day rules
    status: completed
  - id: range-filter-shared
    content: Extract/reuse heatmap date-range filter; default to last 7 reportable days ending T-1
    status: completed
  - id: dashboard-trend-ui
    content: Build daywise-performance-trend.tsx (5 metric lines, group filter, labels, tooltip, legend toggle) and insert in dashboard.tsx
    status: completed
  - id: deploy-changes
    content: Append deploy/CHANGES.md (api restart + admin rebuild)
    status: completed
isProject: false
---

# Dashboard Day-wise Performance Trend

## Confirmed design (from your answers)

Build the **screenshot model**, not the doc’s “one line per group” model:

| Line | Metric |
|------|--------|
| Green | Attendance % |
| Purple | Reflection % |
| Orange | Quiz Score % |
| Blue | Activity Score % |
| Black | Total Score % |

- **Group filter:** `All Groups` (default) or a single group.
- **All Groups:** program **overall** trend — one value per metric per day, aggregated across all groups (member-weighted from the same `GroupDailyPerformance` rows Group Matrix uses).
- **Single group:** that group’s daily component + total scores from `GroupDailyPerformance`.
- **Separate lines:** each metric is its own Recharts `Line` with `connectNulls={false}`, `type="linear"`, and **value labels on every point** (not end-only labels like Student Score Trend). No stacked/derived rendering.

The to-do doc still governs **calculation, reportable days, pending/N/A, tooltips, and date ordering** — only the line semantics follow the screenshot.

```mermaid
flowchart LR
  subgraph api [API]
    GDP[GroupDailyPerformance]
    RYMD[listReportableYmds]
    ENS[ensureDailyScoresForDates]
  end
  subgraph ui [Admin Dashboard]
    LB[Leaderboards]
    TREND[DaywisePerformanceTrend]
    HM[GroupPerformanceHeatmap]
  end
  RYMD --> ENS --> GDP
  GDP --> TREND
  LB --> TREND --> HM
```

---

## 1. Remove Student Score Trend

**Files:**
- [`admin/src/components/student-performance-history-dialog.tsx`](admin/src/components/student-performance-history-dialog.tsx) — remove `StudentScoreTrend` import/render; revert dialog width to `max-w-2xl` if table-only.
- Delete [`admin/src/components/student-score-trend.tsx`](admin/src/components/student-score-trend.tsx).

**Optional API cleanup (low risk, keeps payload smaller):**
- [`api/src/lib/student-report.ts`](api/src/lib/student-report.ts) — remove `attendanceScore` / `quizScore` / `reflectionScore` / `activityScore` from `StudentPerformanceDayRow` if nothing else consumes them.

History table (badges) stays unchanged.

---

## 2. Backend — new trend endpoint

**New:** `GET /api/reports/dashboard/daywise-trend?from=&to=&groupId=`

Add in [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts); implement in new [`api/src/lib/daywise-performance-trend.ts`](api/src/lib/daywise-performance-trend.ts).

### Data source (single source of truth)

Reuse **persisted Group Matrix data**, not the live heatmap calculator in [`group-daily-performance.ts`](api/src/lib/group-daily-performance.ts):

- `listReportableYmds` + `ensureDailyScoresForDates` from [`daily-score-engine.ts`](api/src/lib/daily-score-engine.ts)
- Read `GroupDailyPerformance` rows (same fields as `toGroupRow()`)

### Range & day filtering

| Rule | Implementation |
|------|----------------|
| Default | Last **7 reportable** days ending **T-1** (`shiftYmd(istYmd(), -1)`) |
| Skip Sundays | Same as heatmap [`isSundayYmd`](api/src/lib/group-daily-performance.ts) |
| Non-reportable days | Omit from `days[]` (no 0% fake points) |
| Order | **Newest → oldest** (left = latest), matching doc §10 |
| Pending day | `totalScore: null`; component null if pending for that component |
| N/A component | `null` for that series (gap) |

Parse `from`/`to` with existing [`parseHeatmapRange`](api/src/lib/group-daily-performance.ts) / program-window clamping (same 92-day cap as heatmap when unlocked).

### Payload shape

```ts
{
  from: string;
  to: string;
  groupId: string | null;
  groupName: string | null; // null => "All Groups"
  days: {
    ymd: string;
    displayDate: string;
    weekday: string;
    attendanceScore: number | null;
    reflectionScore: number | null;
    quizScore: number | null;
    activityScore: number | null;
    totalScore: number | null;
    status: 'good' | 'caution' | 'lagging' | 'pending';
    weights: { quiz; attendance; activity; reflection };
    quizApplicable: boolean;
    activityApplicable: boolean;
    reflectionApplicable: boolean;
    attendanceApplicable: boolean;
  }[];
}
```

### Aggregation logic

**Single group (`groupId` set):** map that group’s `GroupDailyPerformance` row per day; scores already match Group Matrix / Group Detail.

**All Groups (`groupId` omitted):** for each reportable day, **member-weighted mean** across all group rows:

```ts
overallMetric = Σ(groupScore × group.memberCount) / Σ(memberCount)
```

Apply per component (`attendanceScore`, `quizScore`, …) and `dailyScore` → `totalScore`. Weights in tooltip = scenario weights from any representative row that day (they are uniform per scenario; pick first applicable group or derive from day scenario flags).

No frontend weight math for totals.

---

## 3. Dashboard UI — new section

**Placement:** in [`admin/src/pages/admin/dashboard.tsx`](admin/src/pages/admin/dashboard.tsx), insert **between** the leaderboard grid and `<GroupPerformanceHeatmap />` (doc §1).

**New component:** [`admin/src/components/daywise-performance-trend.tsx`](admin/src/components/daywise-performance-trend.tsx)

### Layout (match screenshot + DISHA cards)

```
┌ Day-wise Trend (All Groups)     [Last 7 Days ▼] [All Groups ▼] ┐
│ Legend: Attendance | Reflection | Quiz | Activity | Total      │
│ Y: Percentage (%)  0–100                                        │
│ Line chart — newest date on the left                            │
└─────────────────────────────────────────────────────────────────┘
```

- Title dynamic: `Day-wise Trend (All Groups)` or `Day-wise Trend (Group 3)`.
- Card styling matches existing dashboard cards (`lift-card`, typography tokens).

### Filters

**Date range:** reuse the heatmap pattern from [`group-performance-heatmap.tsx`](admin/src/components/group-performance-heatmap.tsx):

- Presets: **Last 7 Days** | **Custom Date Range** (calendar popover, Apply/Reset, program-window clamp, 92-day cap)
- **Default preset logic:** call API with last-7-reportable ending T-1 (not heatmap’s calendar `today-6…today`); preset label still “Last 7 Days”

**Group filter:** `Select` with `All Groups` + each group (same options source as dashboard top filter: `/api/groups/`).

Consider extracting shared `HeatmapRangeFilter` into [`admin/src/components/performance-range-filter.tsx`](admin/src/components/performance-range-filter.tsx) used by heatmap + trend to avoid duplicating ~150 lines.

### Chart (Recharts — fix “adjacent/derived” look)

- 5 independent `<Line>` elements, each with its own `dataKey`
- `type="linear"`, `connectNulls={false}`, `strokeWidth={2}`, circular dots
- **`LabelList`** on each line showing rounded `%` at every non-null point (screenshot style)
- Colors aligned to screenshot: Attendance green (`--brand-green`), Reflection purple, Quiz orange (`--warning`), Activity blue (`--primary`), Total black/near-foreground
- Y-axis: `Percentage (%)`, domain `[0, 100]`, ticks 0/20/40/60/80/100
- X-axis: `displayDate` + `(weekday)` two-line tick; data array ordered newest-first
- Horizontal grid only; `overflow-x-auto` when many days
- **Legend:** clickable to hide/show each metric line (Recharts legend `onClick` toggling `hiddenSeries` state)
- **Tooltip:** date, group scope, all five metrics (N/A / Pending labels), weightage block — per doc §8

Empty state: “No reportable days in this range.”

---

## 4. Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md):

- **api** — restart (new route + optional student-report field removal)
- **admin** — rebuild (new dashboard section, remove student trend)

No migration, no env vars.

---

## 5. Verification checklist

- Student Report row click → table only, no chart
- Dashboard trend appears below leaderboards, above heatmap
- Default: 7 reportable days, ends T-1, Sundays skipped, newest left
- All Groups vs single group changes all five lines
- Values for a single group match Group Matrix for same date
- Pending days = gaps; N/A components = gaps (not 0%)
- Tooltip shows components + weightage
- Legend toggles lines; date custom range matches heatmap UX
- Lines visually independent with per-point labels (unlike Student Score Trend)
