---
name: Group performance heatmap
overview: Add an independent Day-wise Group Performance heatmap on the Management Dashboard. Scores are computed live from existing quiz, attendance, activity, and reflection data using 40/30/30 or 40/20/20/20. Leaderboards and stored scoring tables stay unchanged.
todos:
  - id: scoring-lib
    content: Add live group-daily-performance calculator (IST days, 40/30/30 vs 40/20/20/20, blank vs 0 rules)
    status: completed
  - id: api-route
    content: GET /api/reports/dashboard/group-performance with independent from/to validation
    status: completed
  - id: heatmap-ui
    content: "Dashboard heatmap: own last-7/custom filter, D0…D-n columns, colours, A badge, cell breakdown dialog, sticky/scroll"
    status: completed
isProject: false
---

# Day-wise Group Performance Heatmap

Dashboard-only. Independent date filter. Live calculation. No Prisma models. Existing group leaderboards stay quiz/points-based.

## Placement and filter

Insert the heatmap in [admin/src/pages/admin/dashboard.tsx](admin/src/pages/admin/dashboard.tsx) **after the KPI cards and before** the group/individual leaderboard grid.

The page `FilterTimeline` (Today / Yesterday / Custom) continues to drive KPIs and those leaderboards only.

Heatmap has its own control:

- Default: **Last 7 Days** ending today (IST), columns **D0 … D-6** left to right (D0 = today).
- **Custom**: start + end, Apply. Reject single-day and start > end. `to` cannot be in the future. Max span **92 days** (same cap as the dashboard range helper). Columns stay relative: D0 = range end, then D-1, D-2, … to the right.
- Show the calendar date as a muted sublabel under `D0` / `D-n` so columns stay readable.

Horizontal scroll; **sticky Group column**; **Overall (Avg.)** sticky on the right if practical.

## Scoring (server is source of truth)

New helper [api/src/lib/group-daily-performance.ts](api/src/lib/group-daily-performance.ts), called from a new route. Do **not** persist `daily_score_config` / `group_daily_performance`. Do **not** change [api/src/lib/leaderboard.ts](api/src/lib/leaderboard.ts).

**Activity day (program-wide):** any non-`draft` `Activity` with `activityDate` on that IST calendar day. Then **all** active groups use 40/20/20/20. Otherwise 40/30/30. Never redistribute weights.

```text
No activity:   Quiz×0.40 + Attendance×0.30 + Reflection×0.30
Activity day:  Quiz×0.40 + Attendance×0.20 + Activity×0.20 + Reflection×0.20
```

**Roster:** active, non-ghost students in the group (`realActiveStudentWhere`).

Per group per day, student-level → group component % → weighted daily %:

| Component | Formula |
|-----------|---------|
| Attendance | unique present that day ÷ roster × 100 (any session with `AttendanceSession.date` that day) |
| Quiz | mean of submitted attempt % (`score/maxScore`, authoritative `submitted`/`auto_submitted`) for members who attempted that day’s quiz(zes). Non-attempters are omitted from the average (same idea as dashboard avg quiz). Multiple quizzes that day: average each student’s quiz %, then average those students. If a quiz exists and nobody in the group submitted → quiz % = **0**. |
| Reflection | members with a completed submission (`completedAt` set) ÷ roster × 100 |
| Activity | mean of each roster member’s activity % that day. Individual/`both`: `marks / individualMax`. Group/`both`: `groupMarks / groupMax` (every member inherits the group %). Multiple activities: average. **No marks for that group → 0%** (not blank). |

**Blank cell (no number, grey, excluded from Overall):** that day has no published/closed quiz, **or** no attendance session, **or** no published/closed reflection. No “Pending” / “Not Started” labels.

**Overall:** arithmetic mean of days that have a numeric daily %. One decimal (e.g. 83.3%). Daily cells: one decimal or integer consistently with other dashboard % (use **1 decimal** for daily and overall so 40/30/30 math is visible).

**Sort:** highest Overall, then latest numeric daily as tie-break, then group name.

**A indicator:** on the cell (and optionally the day header) when that column is an activity day.

**Colours:** green ≥ 70, yellow 50–69.99, red < 50, grey blank.

## API

`GET /api/reports/dashboard/group-performance?from=&to=` in [api/src/modules/reports/routes.ts](api/src/modules/reports/routes.ts)

- Auth: `requireAuth` + `requireAdminOrChairman` (chairman already sees Dashboard).
- Reuse IST `from`/`to` parsing (`YYYY-MM-DD`), `from ≤ to`, `to ≤ today`, span 2–92 days.
- Response shape: `days[]` (ymd, offsetLabel `D0`, displayDate, activityApplicable) and `groups[]` (id, name, overall, cells with dailyScore or null, components, weights). Include component breakdown so the UI does not recalculate weights.

```mermaid
flowchart TD
  req[GET group-performance from to]
  days[Expand IST calendar days D0 left]
  act{Non-draft activity that day?}
  wA[Weights 40 20 20 20]
  wN[Weights 40 30 30]
  parts[Group quiz attendance reflection activity percents]
  blank{Quiz and attendance and reflection events exist?}
  cell[Weighted daily percent]
  dash[Blank cell]
  req --> days --> act
  act -->|yes| wA --> parts
  act -->|no| wN --> parts
  parts --> blank
  blank -->|no| dash
  blank -->|yes| cell
```

## Admin UI

New [admin/src/components/group-performance-heatmap.tsx](admin/src/components/group-performance-heatmap.tsx) using existing Card, Table, Calendar/Popover, Dialog.

- Own React Query key, independent of dashboard `from`/`to`.
- Legend matching the spec (Good / Caution / Lagging / blank / A = activity).
- Click a **numeric** cell (or group name on that day) → dialog: Quiz / Attendance / Activity (if applicable) / Reflection with score, weight, contribution, daily total. Follow existing dialog patterns.
- Empty state if no active groups.

## Out of scope

- Unifying heatmap scores with leaderboards or reports.
- `daily_score_config`, stored snapshots, draft/active/finalized lock, admin weight editor.
- The `qr_generation` column error (handled separately).
- Renaming the chairman video page.

## Deploy

API restart + admin rebuild. No migration. Append [deploy/CHANGES.md](deploy/CHANGES.md).
