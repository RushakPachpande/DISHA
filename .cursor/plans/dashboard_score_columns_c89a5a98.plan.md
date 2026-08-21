---
name: Dashboard score columns
overview: Add Total (max marks through To) and rename Score on both dashboard leaderboards; add Percentage and rank groups by that ratio (then faster submission), so smaller groups are not penalized for fewer members.
todos:
  - id: asof-totals
    content: Compute as-of max marks; attach total/%; rank dashboard groups by % then time
    status: completed
  - id: dash-ui-export
    content: "Payload, export sheets, dashboard tables/cards: Total, Score, group Percentage"
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md
    status: completed
isProject: false
---

# Dashboard Total, Score, and group Percentage

Applies only to the **dashboard** snippets ([`admin/src/pages/admin/dashboard.tsx`](admin/src/pages/admin/dashboard.tsx) + [`loadDashboard`](api/src/lib/dashboard-reports.ts)). `/admin/leaderboards` stays all-time raw-score ranking.

## Columns

**Individual:** Rank, Student, Group, **Total**, **Score** (rename from Total Score).

**Group:** Rank, Group, Members, **Total**, **Score**, **Percentage** (group table only).

Mobile cards show the same numbers (group: `%` plus `score / total`).

Export KPI leaderboard sheets match: `total`, `score`, and group `percentage`.

## What Total means (through selected To)

Same sources as Score: published/closed quizzes and `countsForLeaderboard` activities with `scheduledDate` / `activityDate` before `ymdDayBounds(to).end`.

| | Score (unchanged formula) | Total (out of) |
|--|--|--|
| Individual | Quiz attempt scores + individual activity marks | Sum of those quizzes’ max marks (question `marks`) + applicable individual activity max (`maxIndividualMarks` / `maxMarks`) |
| Group | Members’ group-counting quiz points + individual activity marks + group activity marks | `members ×` (group-counting quiz max + applicable individual activity max) **+** applicable group activity max (once per group, not × members) |

Activities with `applicableGroups` only add to those groups (and their members). Empty applicable list = all groups.

That is the fairness rule: 4 students at 10/10 → Total 40, Score 40, **100%**; 8 students at 10/10 → Total 80, Score 80, **100%**.

## Group ranking (dashboard as-of only)

In [`computeOverallGroup`](api/src/lib/leaderboard.ts) keep the existing **raw score** sort for `overallGroup()` (full leaderboards page).

For `overallBoardsAsOf` / dashboard:

1. Attach `total` and `percentage` (`total === 0` → `null`, else round `score / total × 100`).
2. Sort: attempted first, then **percentage desc**, then **earlier** `tieBreakAt` (same `submittedAt` / activity `updatedAt` max as today — faster finish ranks higher), then name / id.
3. Re-rank top 5 after this sort.

Do not change individual sort (still score, then time).

Attach `total` on individual as-of rows the same way for the Total column.

## UI / payload

[`DashboardPayload`](api/src/lib/dashboard-reports.ts):

- `individualLeaderboard`: add `total`
- `groupLeaderboard`: add `total`, `percentage`

Table heads: Total then Score; group adds Percentage (`84%` or `—`).

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): API restart + admin rebuild. No migration.
