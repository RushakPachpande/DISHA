---
name: Multi-program filter fixes
overview: Fix incorrect multi-college/multi-course aggregations on leaderboards, reports, heatmap, and daywise trends by computing each entity against its own course data, then merging rows safely—never summing another course’s quiz denominators or silently using only `courseIds[0]`.
todos:
  - id: helpers-union-window
    content: Add union program window + multi-course resolveDashboardRange helpers
    status: completed
  - id: fix-leaderboards-api
    content: "Fix overallAcrossCourses / daily multi paths: per-row quizCount, % re-rank, no courseIds[0] auto quiz"
    status: completed
  - id: fix-leaderboards-ui
    content: "Admin leaderboard UI: use row.quizCount; neutral multi-course hint"
    status: completed
  - id: fix-heatmap-daywise-matrix
    content: Heatmap, daywise, group-matrix, program-window accept all courseIds
    status: completed
  - id: fix-reports-ranges-export
    content: Dashboard/overview/attendance ranges via union window; multi-aware export; snippet Top-N by %
    status: completed
  - id: fix-groups-filter
    content: Scope GET /api/groups for admin multi-filter + auto-attach params
    status: completed
  - id: tests-and-deploy-note
    content: Add unit tests for multi-course math; append deploy/CHANGES.md
    status: completed
isProject: false
---

# Fix multi-program filter calculations

## Root cause

Two anti-patterns appear wherever super_admin/chairman select multiple courses (including the default “all active programs”):

```mermaid
flowchart TD
  filter["ProgramFilter collegeIds + courseIds"]
  subgraph bad [Broken patterns]
    sumDenom["SUM published quizzes across courses as board.quizCount"]
    firstOnly["Use filter.courseIds[0] only"]
  end
  filter --> sumDenom
  filter --> firstOnly
  sumDenom --> leaderboardBug["UI shows 11/66"]
  firstOnly --> heatmapBug["Heatmap/trend/export ignore other courses"]
```

1. **Denominator inflation** — [`overallAcrossCourses`](api/src/modules/leaderboards/routes.ts) sums `publishedQuizCount` across courses while each student’s `quizzesAttempted` stays course-scoped → **11/66**.
2. **First-course collapse** — many report routes use `req.programScope?.courseId ?? filter.courseIds[0]` so heatmap, daywise trend, group matrix, program window, date-range resolution, and export only see one course.

**Invariant to enforce:** every student/group/quiz metric is computed only against that entity’s `courseId`. Cross-course views may **union rows** for display, but must never mix another course’s quiz count, daily scores, or program window into that row’s math.

---

## Issue inventory

| Area | File(s) | Bug |
|------|---------|-----|
| Overall leaderboard | [`leaderboards/routes.ts`](api/src/modules/leaderboards/routes.ts) `overallAcrossCourses` | `quizCount = Σ` across courses |
| Daily “all quizzes” | same | `quizCount: quizzes.length` = sum of today’s quizzes across courses (header); auto-resolve without `quizId=all` uses `courseIds[0]` only |
| Multi re-rank | `rerankByScore` | Raw scores from different programs/maxima mixed into one rank |
| Heatmap / daywise / matrix / program-window | [`reports/routes.ts`](api/src/modules/reports/routes.ts) ~527–582 | `courseIds[0]` only |
| Dashboard/overview/student/attendance ranges | same ~594–642 | Date bounds via first course’s program window |
| Export | same ~650–699 | Collapses to first college/course pair |
| Dashboard leaderboard snippets | [`dashboard-reports.ts`](api/src/lib/dashboard-reports.ts) `leaderboardSnippets` / `assignTopN` | FlatMap then `slice(0, TOP_N)` without global sort by comparable metric |
| Groups dropdown | [`groups/routes.ts`](api/src/modules/groups/routes.ts) + dashboard/reports | Admins get **all** active groups; not in multi-filter auto-attach |
| Admin UI ratio | [`leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx) ~766, ~1160 | Uses board-level `quizCount` for every row |

Student portal / course-scoped admins are unaffected (single `courseId`).

---

## Chosen approach

Keep one merged table when multiple courses are selected (current UX), but:

- Stamp **per-row** `quizCount` (and `courseId`) from that row’s course.
- Drop misleading board-level sum when `courseIds.length > 1` (header shows a neutral label, not “66 quizzes”).
- Extend heatmap / daywise / matrix / windows to accept **all** selected `courseIds`.
- Re-rank multi-course boards by **percentage** (already used for fair group ranking in [`leaderboard-math.ts`](api/src/lib/leaderboard-math.ts)), not raw score.

---

## Implementation

### 1. Shared multi-course helpers ([`api/src/lib/dashboard-reports.ts`](api/src/lib/dashboard-reports.ts) / small new helper module)

- `loadUnionProgramWindow(courseIds)` → `startDate = min`, `endDate = max` across selected courses’ windows (for range clamping when filter is multi).
- `resolveDashboardRange(query, courseIds: string[])` overload / wrapper that clamps against the union window (replace every `rangeCourseId = courseIds[0]` call site).
- Keep single-course path unchanged for locked admins.

### 2. Leaderboards ([`api/src/modules/leaderboards/routes.ts`](api/src/modules/leaderboards/routes.ts))

**Overall**

```ts
// per course: overallBoardsToday(courseId) + publishedQuizCount(courseId)
// stamp each individual/group row with quizCount + courseId
// merge → rerank by percentage (fallback score/tieBreak)
// response.quizCount = courseIds.length === 1 ? count : null
```

**Daily**

- Multi + auto (no explicit quiz): treat as **all quizzes** (avoid `resolveDailyQuizId(courseIds[0])`).
- Multi + `quizId=all`: keep flatMap of today’s per-course quizzes; do **not** use combined length as a per-row denominator (daily UI already uses status, not X/Y).
- Specific `quizId`: keep current quiz-scoped query (`courseId: { in: courseIds }`).

**Admin UI** ([`leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx), display window if needed)

- Attempted column: `` `${r.quizzesAttempted ?? 0}/${r.quizCount ?? board?.quizCount ?? 0}` ``
- Overall hint: if `board.quizCount == null` → e.g. “Per-course quizzes” instead of summing.

### 3. Heatmap, daywise, group matrix, program window

- [`loadGroupDailyPerformance(from, to, courseIds: string[])`](api/src/lib/group-daily-performance.ts): `ensureDailyScoresForDates` per course; groups/perf where `courseId: { in: courseIds }`.
- [`loadDaywisePerformanceTrend(query, courseIds)`](api/src/lib/daywise-performance-trend.ts): same; if `groupId` set, resolve that group’s `courseId` and require it ∈ filter; if no group, member-weighted average over **all** selected courses’ groups (existing `mapOverallDay`).
- Group matrix / detail: scope by `courseIds` (detail validates group ∈ filter).
- `/program-window`: return union window for the filter.
- Wire routes in [`reports/routes.ts`](api/src/modules/reports/routes.ts) to pass `filter.courseIds` instead of `[0]`.

### 4. Dashboard / overview / attendance / student list ranges

- Replace `rangeCourseId = filter.courseIds[0]` with union-window range resolution; keep `scope = filter` for data queries (already multi-aware via `courseIdsFrom`).
- Attendance `loadProgramWindow(primaryCourseId)` → union window for overall day-number / range labels when multi.
- [`leaderboardSnippets`](api/src/lib/dashboard-reports.ts): after flatMap, sort by percentage then `assignTopN` (same fairness as leaderboards).

### 5. Export ([`reports/routes.ts`](api/src/modules/reports/routes.ts))

- When multi: export rows for **all** selected `courseIds` (students/groups/overall boards concatenated with course-stamped quiz counts), not first pair only.
- Leaderboard export types: reuse the fixed multi helpers.

### 6. Groups list for filter pages

- [`GET /api/groups/`](api/src/modules/groups/routes.ts): for admin portal roles, if `collegeIds`/`courseIds` (or single scope) present, filter `courseId: { in: … }`; otherwise keep current behavior for pages that still use program scope via `withProgramScopeParams`.
- Add `/api/groups` to multi-filter auto-attach in [`admin/src/lib/api.ts`](admin/src/lib/api.ts) `isMultiFilterPath` (or pass params from dashboard/reports the same way leaderboards does for quizzes).

### 7. Tests

- Unit: multi-course overall merge → each row `quizCount ===` that course’s published count; board `quizCount` null when multi; no Σ.
- Unit: heatmap/daywise with 2 courseIds returns groups from both.
- Unit: union program window uses min/max dates.
- Extend [`api/src/tests/leaderboard.test.ts`](api/src/tests/leaderboard.test.ts) / add focused report filter tests.

### 8. Deploy note

- Append [`deploy/CHANGES.md`](deploy/CHANGES.md): API pull + restart (no migration). Admin rebuild if UI hint/ratio changes ship.

---

## Edge cases covered

| Case | Behavior after fix |
|------|-------------------|
| All colleges / all courses | Per-row 11/11 (etc.); heatmap includes every selected course’s groups |
| Mixed quiz counts (11 vs 5) | Each row uses its own denominator; ranks by % |
| Single course selected | Unchanged (`quizCount` board-level still set) |
| Course-scoped admin | Unchanged (forced single pair) |
| Group filter on daywise | Uses that group’s course only; 404 if outside filter |
| Courses with different program dates | Range clamped to union window |
| Export while multi selected | All selected courses’ rows, not first only |

---

## Out of scope

- Syncing Program Filter with Program Scope on Quizzes/Students pages (separate dual-system UX).
- Changing student portal boards (already single-course).
- Schema / enrollment model (students remain one `courseId`).
