---
name: Dashboard KPI accuracy
overview: Default the timeline to Today with only Today / Yesterday / Custom. Recalculate attendance, quiz, activity, and reflection KPIs against the selected IST window so Absent and related cards match roster and session data. Add a Reflections Submitted count and remove the footer alert.
todos:
  - id: api-kpis
    content: Default range to today; average daily attendance; active roster; reflection count in dashboard-reports + export
    status: completed
  - id: ui-filter-cards
    content: Timeline Today/Yesterday/Custom; 4th reflections card; drop footer alert
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md
    status: completed
isProject: false
---

# Dashboard timeline presets and accurate KPIs

## Filter Timeline

In [`admin/src/components/filter-timeline.tsx`](admin/src/components/filter-timeline.tsx):

- Options: **Today**, **Yesterday**, **Custom** only (drop Last 7 / Last 30)
- Default applied range: **Today** (`from = to =` IST today)
- Reset restores **Today**
- Trigger labels: `Today`, `Yesterday`, or custom date(s)

In [`api/src/lib/dashboard-reports.ts`](api/src/lib/dashboard-reports.ts) `resolveDashboardRange`: if `from`/`to`/`date` are omitted, default to **today**, not last 7 days.

[`admin/src/pages/admin/dashboard.tsx`](admin/src/pages/admin/dashboard.tsx) initial state uses a `todayRange()` helper instead of `last7Range()`.

## Recalculate KPIs (server)

Roster for attendance, quiz, activity, and reflections: **`realActiveStudentWhere`** plus optional `groupId` (exclude ghosts and inactive). Total Students / New Registration stay `realStudentWhere` (all registered, including inactive).

**Attendance (fixes Absent = 0 on a multi-day unique count):**

For each calendar day in `[from, to]` that has sessions, compute that day’s distinct present (in-scope students with a present record on any session that day). Then:

- **Present** = mean of those daily present counts (for a single day this equals today’s unique present)
- **Absent** = mean of `(roster − dailyPresent)`
- **Attendance %** = mean of daily `present/roster`, or `null` (`—`) if no sessions in the window

Do not use “unique present across the whole range,” which collapses a week of attendance into Absent 0.

**Quiz:** quizzes with `scheduledDate` in the window, status published/closed.

- Participation: unique in-scope students with a submitted/auto-submitted attempt / roster
- Hint: `completed / roster`
- Avg score: mean of `score/maxScore` on those attempts; `—` if no such quiz

**Activities:** non-draft activities with `activityDate` in the window; eligible vs scored entities as now, but eligible students = **active** in-scope (and applicable groups). Return `{ value, scored, eligible }` so the card can hint `scored / eligible`. `—` if none in the window.

**Reflections submitted (new):** published/closed reflections with `scheduledDate` in the window. Count `ReflectionSubmission` rows for in-scope (active, non-ghost, group filter) students. Payload: `{ count, eligible }` where eligible = roster × reflections in window (or roster if a single reflection). Card shows **count**; hint `count / eligible` when eligible &gt; 0. `—` if no reflection in the window.

**Trends:** previous equal-length window, same formulas. Omit when the previous window has no comparable event.

Export `type=dashboard` KPI sheet: add reflections count; range default today.

## UI

[`admin/src/pages/admin/dashboard.tsx`](admin/src/pages/admin/dashboard.tsx):

- Second KPI row: 4 cards (`xl:grid-cols-4`): Quiz Participation, Avg Quiz Score, Activities Completed (hint scored/eligible), **Reflections Submitted** (PenLine or similar)
- Delete the footer Alert (“All data is updated…”)
- Keep Present / Absent / Avg Quiz Score labels (no “Today” suffix; timeline is the context)

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): API restart + admin rebuild. No env vars, no migration.
