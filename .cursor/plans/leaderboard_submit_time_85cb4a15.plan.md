---
name: Leaderboard submit time
overview: Keep shared rank numbers (same score = same rank). Change server-side sort so earlier `submittedAt` is listed above later ties, using millisecond timestamps, applied identically to daily/overall individual and group boards so dashboard, reports, and the live quiz board cannot disagree.
todos:
  - id: tiebreak-helper
    content: Add tieBreakAt compare helper; update compareIndividuals / compareGroups (score desc, time asc, then name/id). Keep assignRanks dense on score.
    status: completed
  - id: daily-boards
    content: Pass submittedAt as tieBreakAt in dailyIndividual; dailyGroup uses max member timestamp.
    status: completed
  - id: overall-boards
    content: Load attempt submittedAt + activity updatedAt; overall individual/group use max contributing time as tieBreakAt.
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md (API restart only).
    status: completed
isProject: false
---

# Leaderboard: earlier submit wins ties

## Ranking rule (confirmed)

- **Higher score always ranks above lower score.**
- **Same score → earlier server `submittedAt` is listed first.**
- **Rank numbers stay shared / dense** (10 then 10 then 8 → ranks **1, 1, 2**).
- Exact same millisecond (rare): keep today’s last keys (`fullName` / `groupName`, then id) so order is stable and identical on every read.

All four boards, home/dashboard ranks, and report exports already call [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts). Changing sort there is enough for consistency. Ranks are computed on read (not stored). No schema/migration.

```mermaid
flowchart TD
  submit[Quiz submit finalizeAttempt]
  db["QuizAttempt.score + submittedAt TIMESTAMP(3)"]
  sort["Sort: attempted, score desc, tieBreakAt asc, name, id"]
  ranks["assignRanks: dense on score only"]
  boards[Daily and overall individual and group]
  dash[Dashboard ranks]
  reports[Report exports]
  submit --> db
  db --> sort
  sort --> ranks
  ranks --> boards
  ranks --> dash
  ranks --> reports
```

## Sort key: `tieBreakAt`

Add a numeric epoch-ms field used only for ordering (not shown in the UI).

| Board | `tieBreakAt` |
|---|---|
| Daily individual | `submittedAt` of that quiz attempt. `in_progress` (null) sorts **after** any submitted row with the same live score. |
| Daily group | Latest member `tieBreakAt` among members who have a timestamp (when the group reached that total). |
| Overall individual | Latest contributing event: `max(quiz submittedAt, individual activity updatedAt)` for scores that count. Same total → whoever **reached it first** is listed first. Submitting today’s quiz updates this immediately. |
| Overall group | Latest of member `tieBreakAt` values and group-activity `updatedAt`. |

Comparator change in `compareIndividuals` / `compareGroups` (replace name as the first tie-break):

1. `attempted` (true first)
2. `score` descending
3. `tieBreakAt` ascending (`null` last)
4. name, then id (millisecond collision only)

**Leave `assignRanks()` unchanged** so tied scores still share a rank number.

## Data the overall query must load

[`computeOverallIndividual`](api/src/lib/leaderboard.ts) currently selects only `studentId` and `score` from attempts. Extend selects:

- Attempts: `submittedAt`
- Individual activity scores: `updatedAt`
- Group activity scores: `updatedAt`

Aggregate `tieBreakAt` while summing points (do not change how points are calculated).

## Why daily + overall stay in sync after this quiz

- Daily already includes the just-submitted attempt; it will now order by that attempt’s `submittedAt`.
- Overall already invalidates its 30s cache on submit ([`attempts/routes.ts`](api/src/modules/attempts/routes.ts), sweeper, activities). After this change, the new quiz score **and** its `submittedAt` both enter the overall sort in the same request.
- Dashboard (`GET /api/students/me/dashboard`) uses `dailyIndividual` / `overallIndividual` — same order and rank numbers as the leaderboard page.
- Student UI already renders **API array order** ([`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx)); admin default table sort is also API order. No frontend sort change required.
- Timestamp source stays server-side: `finalizeAttempt` sets `submittedAt: new Date()` (Postgres `TIMESTAMP(3)` = milliseconds). Do not use client clocks.

## Out of scope

- Activity-performance CSV ranking in reports (not the quiz leaderboard).
- Podium UI: with shared ranks it still shows one person per medal slot; that person will be the **earliest** submitter at that rank. Later tied students stay in the list with the same rank number.
- No new env vars, Prisma migrations, or npm packages.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull + restart API (`api` only). Leaderboards recompute on the next request; existing `submittedAt` values apply immediately.

## Verification

- Same quiz, same marks, submit ~2s apart → same rank number, earlier row listed first on student + admin daily boards and in dashboard daily rank context.
- Same overall totals after today’s quiz → earlier finisher listed first on overall individual (and group totals analogously).
- Higher score still beats a faster lower score.
- In-progress live score equal to a submitted score: submitted student listed first.
- `npx tsc --noEmit` in `api/`.
