---
name: Leaderboard UI revamp
overview: "Revamp student and admin leaderboards toward the reference: Individual/Group plus Daily (default) / Overall. The API will include every active student with score 0 if they have not attempted, sorted below scored rows. Admins always see Daily rows (pending is a banner); students still wait until release."
todos:
  - id: api-zeros
    content: "Include all active students in daily/overall individual ranking: score 0 + attempted flag, attempted-first sort, then assignRanks"
    status: completed
  - id: student-ui
    content: "Rebuild student leaderboard: Individual/Group pill, Daily default + Overall filter, podium, sticky You row, self highlight"
    status: completed
  - id: admin-ui
    content: "Rebuild admin leaderboards: Daily default, pending banner + rows, KPIs, filters, medals, pagination, export"
    status: completed
  - id: verify
    content: tsc --noEmit in api, student, admin; no leftover 3000/5173/5174 listeners
    status: completed
isProject: false
---

# Leaderboard revamp (Daily first, zeros at bottom)

References: student/admin mock, [design system §28–30](reference-images/ASM_PGDM_Induction_Platform_Design_System.md). Directional UI — not a pixel copy. No notification bell, photo avatars, or fake trend arrows (same as the earlier UI plan).

```mermaid
flowchart TD
  api["api/lib/leaderboard.ts"]
  dailyInd["dailyIndividual: all active students"]
  overallInd["overallIndividual: all active students"]
  studentUi["student/pages/leaderboard.tsx"]
  adminUi["admin/pages/admin/leaderboards.tsx"]
  api --> dailyInd
  api --> overallInd
  dailyInd --> studentUi
  dailyInd --> adminUi
  overallInd --> studentUi
  overallInd --> adminUi
```

## Ranking rules (server-owned)

Update [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts) only. No schema/migration.

**Individual (daily + overall):**

- Start from all `Student` with `isActive: true` (include spec + group).
- Daily: match today’s quiz authoritative `submitted` / `auto_submitted` attempt → `score`, `attempted: true`, `maxScore`. No attempt → `score: 0`, `attempted: false`, `status` omitted.
- Overall: sum those attempts across published/closed quizzes; `attempted` if any such attempt exists; `quizzesAttempted` + `quizCount`.
- **Sort:** attempted first, then score desc, then name. Non-attempters stay below everyone who submitted (including 0-score attempters).
- **Rank:** existing `assignRanks` (tied scores share a rank). Zeros at the bottom share the last rank.

**Group:** still all active groups; score = sum of member individual scores (zeros do not change totals). `memberCount` becomes roster size once individuals include everyone. Keep groups with no attempters at the bottom (`score: 0`).

**Visibility unchanged:**

- Students: empty `rows` while pending; 403 if the quiz visibility flag is off.
- Admins: already receive Daily rows while `pending: true`. Do not hide them in the UI.

Also attach useful meta on daily responses (`releasedAt` from `quiz.leaderboardReleasedAt`) and on overall (`quizCount`). Reports export ([`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts)) will pick up zeros automatically.

Student home ranks ([`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts)) stay gated on release; after release, a non-attempter gets a bottom rank instead of `null`.

## Student UI — [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx)

Replace the 4-tab layout with the reference structure:

- Pill: **Individual | Group**
- Select: **Daily** (default) | **Overall** (hide Overall if that endpoint 403s)
- Quiz name + last updated (`releasedAt` or quiz name)
- **Podium** for ranks 1–3 (layout 2 | 1 | 3): initials circle, gold/silver/bronze rank chip, name, pts — no photos/wreath assets
- Sticky **You** bar (`user.id === studentId` or own `groupId`)
- Full list under podium; current user/group row uses brand-green highlight
- Pending: keep the waiting copy (no leaked rows)
- Fetch Daily by default; load Overall when selected (or prefetch). Type rows properly (stop using `Record<string, unknown>`)

Shell/nav stay as they are (no extra bell, no Attendance tab).

## Admin UI — [`admin/src/pages/admin/leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx)

Match Reports/Students patterns (KPI cards, filters, [`AdminPagination`](admin/src/components/admin-pagination.tsx)):

- Header + subtitle; **Individual | Group** tabs; **Daily | Overall** select (Daily default)
- If `pending`, show a banner **and** the table (fix today’s early return)
- KPI row from the current board (no new endpoint): participants, attempted, average among attempted, highest + name, total points; Daily quiz name / Overall quiz count
- Client filters: group, specialization, search (name/email). Pagination client-side so global rank stays correct
- Table: medal ranks 1–3, initials + name + email, group, specialization, attempted (`1/1` or `0/1` daily; `n/quizCount` overall), score. Group tab: rank, name, members, score
- Export via existing `GET /api/reports/export?type=daily-individual|daily-group|overall-individual|overall-group`
- No date-range picker, sparklines, or invented trend column

## Out of scope

- Pixel-perfect mock, notification system, profile photos, collapsed sidebar
- Changing release/cutoff rules or quiz visibility flags
- Shared UI package; student/admin stay independent

## Verify

- `npx tsc --noEmit` in `api/`, `student/`, `admin/`
- Do not leave listeners on 3000 / 5173 / 5174
