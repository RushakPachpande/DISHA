---
name: Dashboard filter truth
overview: "Make every dashboard number, including group and individual leaderboards, reflect the selected timeline: leaderboard scores are cumulative through To (same scoring rules as overall boards), KPI denominators use the roster as of To, and previous-window trend deltas are removed so nothing outside the filter is shown."
todos:
  - id: asof-leaderboards
    content: Add as-of overall individual/group scoring; dashboard top 5 re-ranked through To
    status: completed
  - id: roster-cutoff-kpis
    content: Use roster as of To for attendance/quiz/activity/reflection denominators
    status: completed
  - id: drop-trends
    content: Remove previous-window trends from API, export extras, and dashboard cards; fix leaderboard titles
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md
    status: completed
isProject: false
---

# Dashboard as source of truth for the filter

The dashboard currently mixes three clocks: KPIs for events in `[from, to]`, **Total Students** as of `to`, and **leaderboards from all-time** [`overallIndividual` / `overallGroup`](api/src/lib/leaderboard.ts). Attendance/quiz denominators also use **today’s** active roster, so Yesterday still includes people who registered today.

You chose **cumulative through To** for scores (like Total Students). `from` does not drop earlier points. `/admin/leaderboards` stays all-time.

## Leaderboards (main bug)

Replace [`leaderboardSnippets`](api/src/lib/dashboard-reports.ts) so it does **not** call cached overall boards.

Reuse the same formula as overall:

- Individual: authoritative submitted quiz attempts + individual activity marks (`countsForLeaderboard`)
- Group: members’ `groupQuizPoints` + individual activity marks + group activity marks

**Cutoff** (inclusive of `to`): event date **strictly before** the start of the next IST day after `to` — `ymdDayBounds(to).end` (same bound as other dashboard date fields).

| Source | Filter |
|--------|--------|
| Quiz attempts | Quiz `scheduledDate < end`, status published/closed, same attempt rules as overall |
| Individual activity scores | Activity `activityDate < end`, type individual/both, `countsForLeaderboard` |
| Group activity scores | Same activity date/type rules as overall group |
| Students in the ranking | Active, non-ghost, `createdAt < inclusiveInstantBounds(from, to).end`, optional `groupId` |

Then **re-rank** (do not keep all-time ranks), keep rows with `attempted`, take top 5.

Member count = in-scope students in that group (as of `to`), not today’s full roster.

Put the as-of computation in [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts) (e.g. `overallIndividualAsOf` / `overallGroupAsOf`) so scoring stays in one place. Do **not** use the 30s overall cache for these calls.

UI in [`admin/src/pages/admin/dashboard.tsx`](admin/src/pages/admin/dashboard.tsx): drop “(Overall)” from titles. Optional subtitle `As of {displayTo}`. **View All** still links to `/admin/leaderboards` (all-time page).

Export sheets already use the dashboard payload — they pick up filtered rows automatically.

## Other KPIs: same roster clock as Total Students

Attendance, quiz, activity, and reflection **events** stay inside `[from, to]` (unchanged).

**Denominator** (`activeRoster` and student/group lists): active, non-ghost, optional group, **and** `createdAt < instant.end`. Yesterday’s Present/Absent/quiz % will not include today’s registrants.

Total Students / New Registration already use the registered (including inactive) cutoff; leave that as is.

## No extra calculations

Previous-window trends compare dates **outside** the selected filter. Stop computing `previousWindow` / `trendFrom` on the dashboard.

- Payload can keep `{ value, delta: null, direction: null }` so the admin types stay stable, or simplify later; UI already hides flat/null trends.
- Do not pass `delta` in the export KPI extras.
- Drop `toTrend(...)` usage on the dashboard cards (Present, Absent, Attendance %, Avg Quiz Score, Activities, Reflections).

Keep in-window hints (`completed / roster`, `scored / eligible`) — those are the selected range, not extra periods.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): API restart + admin rebuild. No migration, no env vars.
