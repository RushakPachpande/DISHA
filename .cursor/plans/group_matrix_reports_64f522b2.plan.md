---
name: Group Matrix Reports
overview: Add Group Matrix and Group Detail under Admin Reports, backed by a persisted daily-score table that is also the source for the dashboard heatmap. Calculations use the four approved weightage scenarios, with Pending only when activity marks are missing.
todos:
  - id: schema-engine
    content: Add GroupDailyPerformance + StudentDailyPerformance models, migration, and shared daily-score engine with 4 weightage scenarios, N/A vs Pending, status, reportable days
    status: completed
  - id: persist-hooks
    content: Upsert/finalize scores on report reads and after attendance, quiz, activity, and reflection mutations; switch heatmap loader to persisted rows
    status: completed
  - id: api-export
    content: Add group-matrix and group-detail GET endpoints plus Excel/CSV export types
    status: completed
  - id: admin-ui
    content: Reports submenu, Group Matrix page (3-day pagination), Group Detail page (date tabs, student table), exports, calculation info card
    status: completed
  - id: qa-deploy
    content: Unit tests for scoring/pagination consistency; deploy/CHANGES.md for migrate + API restart + admin rebuild
    status: completed
isProject: false
---

# Group Matrix and Group Detail Reports

## Feasibility

This is **feasible** with the data already in Postgres. The dashboard heatmap in [`api/src/lib/group-daily-performance.ts`](api/src/lib/group-daily-performance.ts) already computes group-level Attendance %, Quiz %, Reflection %, and Activity % per IST day.

What is **not** built yet: Group Matrix UI, Group Detail / student-wise view, status bands, reportable-day pagination, N/A vs Pending, the four **fixed** weightage scenarios, and a persisted score table.

Chosen scope (from your answers):

- Persist daily scores and use them for **Group Matrix, Group Detail, and the heatmap**
- **Pending** only when an activity was conducted and admin marks are missing
- Quiz no-attempt = **0%** (included in the group average)
- Reflection not submitted = **not submitted** (pulls Reflection % down)
- Unmarked attendance = **Absent (0%)**
- Leaderboards stay on raw points (out of scope)

**Note:** Heatmap numbers will change. Today, no-quiz days equal-split remaining weights (~33/33/33). Group Matrix requires **40 / 30 / 30** (attendance / activity / reflection) when there is no quiz. Missing activity marks are currently treated as 0%; they will become Pending instead.

---

## Product shape

```mermaid
flowchart LR
  subgraph adminUi [Admin]
    Nav[Reports submenu]
    Matrix[Group Matrix page]
    Detail[Group Detail page]
    Heatmap[Dashboard heatmap]
  end
  subgraph api [API]
    Engine[Daily score engine]
    Table[group_daily_performances + student_daily_performances]
  end
  Nav --> Matrix
  Matrix -->|"group_id + date"| Detail
  Matrix --> Engine
  Detail --> Engine
  Heatmap --> Engine
  Engine --> Table
```

- **Group Matrix** is a **separate page** (not a tab on the current Reports page). Existing Reports still have a shared date filter; Matrix must not.
- Routes: `/admin/reports/group-matrix` and `/admin/reports/group-matrix/:groupId?date=YYYY-MM-DD`
- Sidebar: collapsible **Reports** submenu under Management (Overview / Student / Attendance / Quiz stay on `/admin/reports?tab=…`; **Group Matrix** is the new child). Do not add Activity/Reflection report items that do not exist yet.
- Chairman access: extend the existing reports path prefix check so `/admin/reports/group-matrix` works.
- No global date picker on Matrix. The mockup range text is a **read-only label** for the 3 days on the current page. Pagination: First / Prev / numbers / Next / Last over **reportable days**, 3 per page, newest first, anchored at **T-1**.

---

## Calculation rules (single engine)

Extract and extend [`api/src/lib/group-daily-performance.ts`](api/src/lib/group-daily-performance.ts) into a dedicated engine (e.g. `api/src/lib/daily-group-score.ts`) used by Matrix, Detail, heatmap, and exports.

**Roster:** active non-ghost students in the group (`realActiveStudentWhere`). Empty groups: components N/A, excluded from numeric rank (or ranked last).

**Conducted (N/A if not):**

- Attendance: at least one `AttendanceSession` on that IST date
- Quiz: at least one quiz with `scheduledDate` that day and status `published` or `closed`
- Reflection: at least one reflection with `scheduledDate` that day and status `published` or `closed`
- Activity: at least one activity with `activityDate` that day and status not `draft`. If the activity has `ActivityGroup` rows, it applies only to those groups.

**Component formulas (group):**

- Attendance % = unique present students that day (union across sessions) ÷ roster × 100
- Reflection % = students with `completedAt` set ÷ roster × 100
- Quiz % = mean of **every** roster student’s quiz % that day (authoritative submitted attempts only; no attempt = 0). Multiple quizzes: mean of that student’s quiz %s, then mean across roster
- Activity % = existing heatmap mix of individual and/or group mark %s (`activity-caps.ts`), averaged across applicable activities and members

**Pending (activity marks only):** for each applicable activity that day:

- `individual` / individual half of `both`: any roster student missing `IndividualActivityScore` → Pending
- `group` / group half of `both`: missing `GroupActivityScore` for that group → Pending

If Pending: show **Pending** for Activity and Total; Status = **Pending**. Do not treat missing marks as 0%. Other complete components still display.

**Weightage — only these four (no extra redistribution):**

| Scenario | Quiz | Attendance | Activity | Reflection |
|---|---:|---:|---:|---:|
| Quiz + Att + Ref | 40 | 30 | — | 30 |
| Quiz + Att + Act + Ref | 40 | 20 | 20 | 20 |
| No quiz + Att + Act + Ref | — | 40 | 30 | 30 |
| No quiz + no activity | — | 50 | — | 50 |

Scenario is chosen from **quiz conducted** and **activity applicable to that group**. Store the weights on the row.

If attendance or reflection is not conducted, that component is N/A. The approved formulas all expect both, so **Total and Status are Pending** until those conducted flags match a complete scenario (do not invent a fifth weight split).

**Status** once Total exists: `>= 70` Good, `50–69.99` Caution, `< 50` Lagging.

**Rank:** by Total desc among groups with a numeric total; Pending groups after those; ties broken by group name.

**Student-wise (Group Detail):** same weights and conducted flags as the group-day. Per student: attendance 100 or 0 (present in any session); reflection 100 or 0; quiz % with 0 if no attempt (mockup also shows marks / max); activity % from that student’s marks (group activity marks apply to every member). Student Total must use the same scenario as the group. Group Total stays the **group-level** component formula (not the mean of student totals), which matches the spec: compute components at group level, then weight.

**Reportable day:** IST date ≤ today, and at least one conducted component (attendance, published/closed quiz, published/closed reflection, or non-draft activity). Skip empty Sundays and empty weekdays. Default Matrix page starts at T-1 and walks backward through reportable days only.

---

## Persistence and freshness

New Prisma models (new migration only):

- `GroupDailyPerformance` — unique `(groupId, date)` with component scores (nullable = N/A), weights, `dailyScore`, `status`, applicability flags, `activityPending`, `calculationScenario`, `rank`, `finalizedAt`
- `StudentDailyPerformance` — unique `(studentId, date)` with the student-wise snapshot used by Group Detail/export

**Write path:**

1. `upsertDailyScoresForDate(ymd)` recomputes all active groups + members and upserts both tables
2. Call it lazily from Matrix / Detail / heatmap GETs for any requested date that is missing or not finalized
3. Also call it from existing mutation routes after attendance marks, quiz submit, activity score save, and reflection complete — so Pending clears as soon as marks are entered

**Finalize:** set `finalizedAt` when the date is before today IST **and** the group-day is not activity-Pending and the scenario is complete. Reads for finalized rows return the snapshot (stable weights/scores). If source data for a finalized day later changes (admin edits marks), recompute that date anyway so reports stay accurate; `updatedAt` reflects the refresh.

Heatmap [`loadGroupDailyPerformance`](api/src/lib/group-daily-performance.ts) becomes a thin reader over `GroupDailyPerformance` (ensure-then-read for the `from`/`to` range). Keep the current heatmap response shape so [`admin/src/components/group-performance-heatmap.tsx`](admin/src/components/group-performance-heatmap.tsx) keeps working; cell breakdown should show N/A / Pending correctly.

---

## API

In [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts):

- `GET /api/reports/group-matrix?page=1` — 3 reportable days, each with ranked groups (mentor name from `Group.mentor`), conducted badges, pagination meta (`totalDays`, `from`, `to`)
- `GET /api/reports/group-matrix/:groupId?date=` — group header, summary cards, student rows, date-tab list (all reportable days), same totals as Matrix
- Export types on existing `GET /api/reports/export`: `group-matrix` (all reportable days in the program window, not only the page) and `group-matrix-detail` (one group + one date), Excel and CSV via `sendTabularExport` / `sendWorkbookExport`

All admin/chairman auth, same as other reports.

---

## Admin UI

Follow existing DISHA admin tables, cards, badges, `FormatExportMenu`, and `AdminPagination`.

- [`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx) — Reports submenu; highlight for `/admin/reports` and `/admin/reports/group-matrix`
- [`admin/src/App.tsx`](admin/src/App.tsx) — lazy routes for matrix + detail
- New pages: `admin/src/pages/admin/reports-group-matrix.tsx`, `admin/src/pages/admin/reports-group-detail.tsx`
- Matrix: title **Group Matrix — Day-wise Overview**, 3 stacked day tables, Quiz/Activity conducted chips, Group Name → detail with that date, calculation info card, Excel/CSV
- Detail: back link, group + mentor + member count, date tabs, five summary cards, student table with rank/status, same info card, Excel/CSV. Student names are **not** a new drill-down (spec marks that as future)
- Status badges: Good / Caution / Lagging / Pending using existing badge variants (green / yellow / red / muted)

Keep the current **Group Report** tab (cumulative roster). It is a different report.

---

## Tests and deploy

- Unit tests for scenario selection, Pending vs 0%, status bands, reportable-day pagination (skip empty Sunday), and “Matrix total === Detail summary” for the same group-day
- After code lands: append [`deploy/CHANGES.md`](deploy/CHANGES.md) — `git pull`, `npx prisma migrate deploy` in `api/`, `npm ci` as needed, API restart, admin rebuild

## Out of scope

- Activity Report / Reflection Report nav items
- Student-level drill-down from Group Detail
- Changing leaderboard scoring
- Hand-editing old Prisma migrations
