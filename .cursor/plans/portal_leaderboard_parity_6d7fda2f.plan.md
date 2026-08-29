---
name: Portal leaderboard parity
overview: Bring the student/mentor Rank page in line with the admin leaderboard (Top 5, Bottom 5, full table, no KPI cards), with score-breakdown clicks limited to the student themselves or a mentor’s own group members.
todos:
  - id: dup-highlights
    content: Copy pickHighlights + RankHighlights (admin size) into student app
    status: completed
  - id: rewrite-rank-page
    content: "Rewrite leaderboard.tsx: Top 5 / Bottom 5 + admin-like table; drop podium/KPIs/admin extras"
    status: completed
  - id: click-rules
    content: "Clickable rows: student self / mentor group members; breakdown dialog with correct APIs"
    status: completed
  - id: group-history-api
    content: Add GET /api/students/me/group-history for student own-group breakdown
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for API + student rebuild
    status: completed
isProject: false
---

# Portal Rank page: match admin (no KPIs)

Student and mentor already share [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx) at `/leaderboard` and `/mentor/leaderboard`. Today it is a podium + full list. This work replaces that layout with the **admin board content** (minus KPI cards and admin-only controls).

No new nav. Keep **Individual / Group** (when `groupLeaderboardEnabled`) and **Today / Overall**. No quiz picker, search, filters, or export.

```mermaid
flowchart TD
  page[Rank page]
  api[GET /api/leaderboards/*]
  page --> api
  api --> highlights[Top 5 and Bottom 5]
  api --> table[Full table]
  table -->|student self or mentor members| dialog[Score breakdown dialog]
```

## Layout (what stays vs goes)

**Show (same selection rules as admin):**
- **Top 5 / Bottom 5** via duplicated [`pickHighlights`](admin/src/lib/leaderboard-highlights.ts) (attempted rows only, rank sort, bottom = last 5 *after* excluding the top 5).
- **Full table** with the same data columns as admin: Rank, Student/Group, Group or Members, Attempted (individual), Total, Score, Percentage.
- Keep 15s polling and existing 403 / pending / empty handling.

**Do not show:** KPI cards, projector window, export, quiz select, search, group/spec filters, pagination.

**Replace:** the 3-person `Podium`. Highlights are **not** clickable (same as admin).

**Apps stay independent:** copy helpers/UI into the student app — [`student/src/lib/leaderboard-highlights.ts`](student/src/lib/leaderboard-highlights.ts) and [`student/src/components/rank-highlights.tsx`](student/src/components/rank-highlights.tsx) (admin `size` only; stack the two cards on small screens).

**Privacy vs admin table:** do **not** show emails on the portal table (admin does). Names + group/spec are enough.

## Row click → score breakdown

| Viewer | Individual board | Group board |
|--------|------------------|-------------|
| Student | Own row only (`studentId === user.id`) | Own group only (`groupId === user.groupId`) |
| Mentor | Members of assigned group (`row.groupId === user.groupId`) | Own group only |

Non-clickable rows: no pointer cursor, no keyboard handler.

**APIs (server remains authority):**
- Student individual: existing [`GET /api/students/me/history`](api/src/modules/students/routes.ts).
- Mentor individual: existing [`GET /api/students/:id/history`](api/src/modules/students/routes.ts) (`assertMentorCanViewStudent` already blocks other groups).
- Mentor group: existing [`GET /api/groups/:id/history`](api/src/modules/groups/routes.ts) (already scoped to assigned group).
- Student group: **add** `GET /api/students/me/group-history` (`requireStudent`, student’s `groupId`, reuse `buildGroupScoreHistory`). Do not open the staff groups history route to all students.

Dialog: generalize the existing student breakdown UI so the title is the clicked name (admin pattern: `{name} — score breakdown`), and mentor/student group views render the group history tables (quiz/member/activity subtotals) like [`ScoreBreakdownDialog`](admin/src/pages/admin/leaderboards.tsx).

## Suggestions included (small UX, still in scope)

- **Highlight** the student’s own row and, for mentors, all member rows (and own group on the group board): primary inset + “You” / “Your group” chip. Mentors currently never match `studentId`, so this is the main mentor fix.
- **Sticky You / Your group bar** above the table (already exists for students) so people can open breakdown without scrolling a long list. Mentor: bar for the assigned group on the group board; on individual, no fake “you” row — members are highlighted in the table instead.
- Optional chip in Top/Bottom 5 when that highlight row is you / your group / a mentee (display only, still not clickable).

Out of scope unless you ask later: mentor home rank widgets, quiz picker, search/pagination.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull, rebuild student, restart API if the new `me/group-history` route is added.
