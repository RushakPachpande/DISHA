---
name: Student report trend
overview: Add a four-series day-wise line chart (Attendance, Quiz, Reflection, Activity) to the admin Student Report history dialog, using the same 0–100% daily component scores as the Student Summary table and group heatmap.
todos:
  - id: api-scores
    content: Add daily component scores to StudentPerformanceDayRow / loadStudentPerformanceHistory
    status: completed
  - id: trend-chart
    content: Build Recharts LineChart (legend, Day N+date ticks, gaps, end labels)
    status: completed
  - id: dialog
    content: Place chart above history table; widen dialog
    status: completed
  - id: deploy
    content: Append deploy/CHANGES.md (API restart + admin rebuild)
    status: completed
isProject: false
---

# Student Report day-wise trend chart

## What to plot

Use **the same daily component %** already stored on `StudentDailyPerformance` and shown in the heatmap breakdown / Student Summary averages (`api/src/lib/daily-score-engine.ts`):

- **Attendance:** 100 present / 0 absent (N/A if no session that day)
- **Reflection:** 100 submitted / 0 not (N/A if no reflection that day)
- **Quiz:** `quizScore` = marks/max × 100 (N/A if no quiz; 0 if not attempted)
- **Activity:** `activityScore` (N/A if none; null while pending)

Y-axis **0–100**. Do **not** use leaderboard raw marks or a running total — those are a different scoring system.

X-axis: every calendar day from **induction start** through **today** (already how [`loadStudentPerformanceHistory`](api/src/lib/student-report.ts) builds `days` via `overallAttendanceRange`). Label ticks as **Day N** + short date (e.g. `17 Aug`), with Day 1 = `from`.

N/A / pending days are **gaps** (`null`, do not connect across). Last non-null value per series is labeled at the right of the line (same idea as the sample chart).

No fifth “Overall” line unless you ask for it later; the sample’s “Overall” was group totals, not this four-metric student view.

## Data (API)

Extend each day in `StudentPerformanceDayRow` with numeric cells. Keep the existing categorical marks so the history **table is unchanged**.

```ts
attendanceScore: number | null;
reflectionScore: number | null;
quizScore: number | null;
activityScore: number | null;
```

Map from the daily row already loaded in `loadStudentPerformanceHistory` (same fields used by `aggregateStudentDays`). Still call `ensureDailyScoresForDates` first.

`GET /api/reports/student?studentId=` stays the same URL; payload grows. Admin/chairman only (existing auth).

## UI (admin only)

Student Report is the admin **Student Summary** flow: row click → [`student-performance-history-dialog.tsx`](admin/src/components/student-performance-history-dialog.tsx). Put the chart **above** the existing day-wise table in that dialog.

- New presentation component [`admin/src/components/student-score-trend.tsx`](admin/src/components/student-score-trend.tsx)
- **Recharts** `LineChart` (already in `admin/package.json`; same pattern as Enneagram radar — no new library, no shared package)
- Layout to match the sample: title **Student Score Trend**, horizontal legend (Attendance / Quiz / Reflection / Activity), circular markers, horizontal grid only, end-of-line last values
- Distinct colors via existing tokens (`primary`, `brand-green`, `warning`/`chart` fallbacks) — not hardcoded screenshot purple/orange unless they already exist
- Widen the dialog (`sm:max-w-4xl` or similar) so the chart and table both fit; chart height ~240–280px; horizontal scroll if many days
- No “View Full Trend” link — this dialog already covers start→today

Business logic stays on the API; the chart only renders the numbers it is given.

## Out of scope

- Student app / mentor progress (this report is admin)
- Admin student-detail page (unless you want the same chart copied there later)
- Group Score Trend line chart on the dashboard (heatmap stays as-is)

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): API restart (history payload) + admin rebuild. No migration, env, or student rebuild.

## Verify

- Open Reports → Student Summary → a student: chart + table; Day 1 aligns with induction start
- Days with no quiz/activity: those series gap; attendance/reflection still plot when applicable
- Values match heatmap component % for the same student/day
- Table badges still work; empty induction window still shows the existing empty copy
