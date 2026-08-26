---
name: Unify score calculations
overview: Unify every score, rank, total, and percentage in the admin portal onto one server-side engine so dashboard, leaderboards, reports, and student numbers match the applied filters. Dashboard group columns (Rank, Group, Members, Total, Score, Percentage) become the source of truth; groups rank by percentage everywhere.
todos:
  - id: engine-unify
    content: Return total + percentage from overallBoardsAsOf and daily boards; rank groups by percentage; Daily quizId=all aggregates today’s quizzes
    status: completed
  - id: wire-routes
    content: Switch overall/daily leaderboard routes, reports overview, student report, and exports to the same as-of engine
    status: completed
  - id: fix-history
    content: Align group score-history quiz totals with countsForGroupLeaderboard
    status: completed
  - id: admin-columns
    content: Match leaderboards/dashboard/reports/student tables to Rank + Total + Score + Percentage; All quizzes sends quizId=all; KPIs use filtered rows
    status: completed
  - id: tests-deploy
    content: Unit tests for % ranking, Daily all-quizzes, as-of consistency; deploy/CHANGES.md
    status: completed
isProject: false
---

# Unify score calculations and leaderboard columns

## Why numbers disagree today

The same groups can rank differently because **two ranking rules** and **two date scopes** are in use.

Your dashboard example is the smoking gun: Group 1 is **191 / 300 = 64%** (rank 1) while Group 7 is **192 / 350 = 55%** (rank 2). [Leaderboards](admin/src/pages/admin/leaderboards.tsx) ranks groups by **raw score**, so Group 7 (or Group 6 at 217) would sit above Group 1.

```mermaid
flowchart TD
  subgraph today [Current split]
    Dash["Dashboard /api/reports/dashboard"]
    LbOverall["Leaderboards Overall"]
    LbDaily["Leaderboards Daily + All quizzes"]
    Reports["Reports Groups / Student"]
    Dash --> EngineA["overallBoardsAsOf: as-of to date, rank groups by %"]
    LbOverall --> EngineB["overallGroup: all-time, rank by raw score, no Total/%"]
    LbDaily --> EngineC["resolveDailyQuizId: auto-picks ONE quiz"]
    Reports --> EngineD["overallBoardsAsOf with from-to window"]
  end
  subgraph target [Target]
    One["Single engine: overallBoardsAsOf / dailyBoards"]
    Dash2["Dashboard top 5"]
    Lb2["Leaderboards full table"]
    Rep2["Reports overall columns"]
    One --> Dash2
    One --> Lb2
    One --> Rep2
  end
```

Other mismatches:

- **Daily + "All quizzes"** does not mean all quizzes. Omitting `quizId` calls [`resolveDailyQuizId()`](api/src/lib/resolve-quiz.ts), which auto-picks one quiz (and can even fall back to a previous day).
- **Dashboard leaderboards** are cumulative **as-of `to`** (`eventEnd` only) and labeled "As of {date}". **Reports overall scores** pass `reportEventWindow(from, to)`, so a "today" report is **today-only**, not as-of today. That is the student/report vs dashboard score drift.
- **Group score breakdown** in [`score-history.ts`](api/src/lib/score-history.ts) sums **all** member quiz points; the group board uses only quizzes with `countsForGroupLeaderboard`.
- Leaderboards group table is missing **Total** and **Percentage**. Dashboard group table is the source of truth.

Heatmap / Group Matrix weighted daily % stays on its own engine. That is a different metric (attendance/quiz/activity/reflection weights), not leaderboard points.

## Source of truth

**Group tables everywhere:** Rank, Group, Members, Total, Score, Percentage.

- **Total** = max possible points for that row’s scope
- **Score** = earned points in that scope
- **Percentage** = `round(score / total × 100)` (or `—` if total is 0)
- **Group rank** = percentage desc (then existing tie-breaks: attempted, submit time, name, id)

**Individual score columns:** Rank, Student, Group, Total, Score, Percentage (add Percentage on the dashboard individual snippet so both dashboard tables share the same score columns). Individual **rank stays by Score** (current dashboard behavior), with Total/Percentage displayed.

Report-only extras may stay (Code, Mentor on Groups report; Specialization on individual leaderboards because of the spec filter). Score columns themselves stay identical.

## Filters (Daily / All quizzes / Overall)

| Filter | Meaning | Data included |
|---|---|---|
| **Daily + All quizzes** | All published/closed quizzes **scheduled today (IST)** | Sum of those quizzes. **No activities.** If none today → empty/pending. **Do not** fall back to yesterday. |
| **Daily + one quiz** | That quiz only | That quiz’s points / max. Group board still skips the quiz when `countsForGroupLeaderboard` is false. |
| **Overall** | Cumulative as-of **end of today IST** | Same formula as dashboard: quizzes + leaderboard-counting activities. Matches dashboard when the dashboard date is today. |

Admin "All quizzes" will send an explicit param (`quizId=all`). Student portal (no picker) keeps auto-resolve of **today’s** single quiz when `quizId` is omitted, so student Daily stays a live per-quiz board.

Dashboard timeline: KPIs stay `from–to`. Leaderboard snippets stay **as-of `to`** (the "As of" label is correct). Reports **overall** Score/Total/Percentage/Rank will use the same as-of `to` so they match the dashboard for that end date. Range-only columns (attendance, period quiz score) stay `from–to`.

Client search / group / spec filters on Leaderboards: table ranks stay server ranks; KPI cards (average, highest, totals) will use the **filtered** rows so they match what is on screen.

## API / engine ([`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts))

1. Extend `overallBoardsAsOf` so **individuals** also get `total` + `percentage` (already has `total`; add `%`).
2. Switch **Overall** routes in [`api/src/modules/leaderboards/routes.ts`](api/src/modules/leaderboards/routes.ts) from `overallIndividual()` / `overallGroup()` to `overallBoardsAsOf({ eventEnd: endOfToday, studentCreatedBefore: now })`. Return `total` and `percentage` on every row. Groups already ranked by `%`.
3. Add **Daily all-quizzes** path: when `quizId=all`, load today’s published/closed quizzes, aggregate per student (sum score, sum max), then build the group board from those rows with `total = members × todayGroupQuizMax` and `%`. Rank groups by `%`. Single-quiz Daily also returns `total` (`maxScore`) and `%`, and group Daily ranks by `%`.
4. Keep `overallIndividual()` for cache invalidation / student self-view if needed, but any **displayed overall rank/score** in admin should come from `overallBoardsAsOf` so it matches the dashboard.
5. Point [`reports-overview.ts`](api/src/lib/reports-overview.ts), [`student-report.ts`](api/src/lib/student-report.ts), and group/student exports in [`reports/routes.ts`](api/src/modules/reports/routes.ts) at **as-of `to`** (`eventEnd` only, no `eventStart`) for overall Score/Total/%/Rank.
6. Align [`score-history.ts`](api/src/lib/score-history.ts) group member quiz totals with `countsForGroupLeaderboard` so the breakdown footer matches the group board.
7. Exports `daily-*` / `overall-*` include Total and Percentage. Daily + All quizzes export no longer requires a single `quizId`.

## Admin UI

**[`admin/src/pages/admin/leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx)**

- Group table columns = dashboard: Rank, Group, Members, Total, Score, Percentage. Drop Attempted / Students / Activities from the group table.
- Individual: add Total and Percentage next to Score; keep Specialization (filter). Daily can keep an Attempted status chip (Submitted / In progress) as non-score metadata.
- "All quizzes" → `?quizId=all`. Period Daily only shows the quiz picker.
- KPIs derived from `filtered` rows, not the unfiltered payload.
- Sort keys include `total` and `percentage`.

**[`admin/src/pages/admin/dashboard.tsx`](admin/src/pages/admin/dashboard.tsx)**

- Add Percentage to the individual snippet (same formula). Group table already correct; ranks will match Leaderboards Overall top rows.

**Reports**

- Groups tab already has Total/Score/Percentage; after the as-of fix, ranks/scores match dashboard for the same `to`.
- Student report: show Overall as Score + Total + Percentage (not a lone Overall Score). Rank is the as-of overall individual rank.

**Projector** [`leaderboard-display.tsx`](admin/src/pages/admin/leaderboard-display.tsx): pass `quizId=all` for All quizzes; highlights can show `score / total` and `%` when present.

## Tests

Add [`api/src/lib/leaderboard.test.ts`](api/src/lib/leaderboard.test.ts) (pure helpers + a few engine cases if fixtures exist):

- Two groups, higher raw score but lower `%` → `%` rank wins (the Group 1 vs Group 7 case).
- Daily `quizId=all` sums two same-day quizzes; a specific `quizId` does not.
- Daily does not include a previous-day quiz when today has none.
- Reports/dashboard as-of `to` equals overall board for that `to`; a from-to window is **not** used for overall score.
- Group history quiz slice equals `groupQuizPoints`.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull, API restart (scoring in `api/src/`), admin rebuild. Student app only if student Daily query string / columns change; default omitted-`quizId` path stays auto-resolve so a student rebuild is optional.
