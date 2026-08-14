---
name: Instant leaderboard release
overview: Remove the daily leaderboard release gate (endsAt / active-attempt wait) so ranks are computed immediately from authoritative submitted attempts on every API read. Daily boards show submitted students/groups only; overall boards stay cumulative. No WebSockets—refresh (or lightweight query invalidation after submit) picks up new ranks.
todos:
  - id: api-leaderboard-lib
    content: Remove release gate; add latestDailyUpdate; filter daily boards to submitted-only rows/groups
    status: completed
  - id: api-routes
    content: Update leaderboards, attempts, students dashboard, and attempt-sweeper call sites
    status: completed
  - id: student-ui
    content: Update leaderboard pending/empty copy, quiz-take completion + query invalidation, home rank text
    status: completed
  - id: admin-ui
    content: Remove pending banner; relabel daily KPIs; empty-state copy
    status: completed
  - id: verify
    content: tsc in api/student/admin + manual submit/rank/reattempt matrix
    status: completed
isProject: false
---

# Instant leaderboard on submit

## Current vs target

Leaderboards are **already computed on read** in [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts) from authoritative `submitted` / `auto_submitted` attempts. There is **no cached leaderboard table**. The only thing blocking “instant” behavior is the **release gate**:

```mermaid
flowchart LR
  submit[Student submits] --> finalize[finalizeAttempt sets score]
  finalize --> gate{leaderboardPending?}
  gate -->|before_end or active_attempts| empty[Students get pending + empty rows]
  gate -->|released| compute[dailyIndividual / dailyGroup / overall]
  compute --> ui[UI refresh shows ranks]
```

**Target flow:**

```mermaid
flowchart LR
  submit[Student submits] --> finalize[finalizeAttempt sets score]
  finalize --> compute[Next GET recomputes all boards]
  compute --> ui[Refresh shows updated daily + overall + group ranks]
```

No schema migration. Keep `leaderboardReleasedAt` column unused (deprecated) to avoid touching applied migrations.

---

## API: remove release gate

### 1. [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts)

**Delete** `maybeReleaseLeaderboard` and `leaderboardPending` (and all imports/callers).

**Add** `latestDailyUpdate(quizId)` — `MAX(submittedAt)` over authoritative submitted/auto_submitted attempts for that quiz. Used as `updatedAt` in API responses (replaces `releasedAt` from `leaderboardReleasedAt`).

**Change daily compute** (user chose **submitted-only** for daily):

- `dailyIndividual(quizId)`: build rows as today, then **filter to `attempted === true`**, then sort + `assignRanks`. Non-submitters are omitted from the daily board until they finish.
- `dailyGroup(quizId)`: derive from filtered individuals; **keep only groups with `attemptedCount > 0`** before sort + rank.

**Leave overall unchanged** in roster policy: all active students/groups, attempted first, dense rank on cumulative score. A today submit immediately affects overall because `overallIndividual()` already sums all authoritative submitted attempts on published/closed quizzes.

Ranking contract stays: attempted first → score desc → name → id; dense rank on score.

### 2. [`api/src/modules/leaderboards/routes.ts`](api/src/modules/leaderboards/routes.ts)

Daily routes (`/daily/individual`, `/daily/group`):

- Remove `maybeReleaseLeaderboard`, `leaderboardPending`, and the admin/student split that returns empty rows while pending.
- `pending: true` **only** when `resolveQuizId` returns null (`reason: 'no_quiz'`).
- Otherwise always return computed rows (may be empty before first submit).
- Response meta: `updatedAt` from `latestDailyUpdate(quizId)`; keep `releasedAt` as optional alias to `updatedAt` for minimal frontend churn, or rename in both apps consistently to `updatedAt`.
- Still enforce visibility flags (`dailyLeaderboardVisible`, etc.) via existing `canSee`.

Overall routes: unchanged logic; already live.

### 3. [`api/src/modules/attempts/routes.ts`](api/src/modules/attempts/routes.ts)

- Remove `maybeReleaseLeaderboard` call after submit (scoring already happens in `finalizeAttempt`).
- On admin reattempt grant: remove `leaderboardReleasedAt: null` update. Reattempt already works via `isAuthoritative`:
  - Grant + start: old attempt marked non-authoritative → student **drops off daily board** until they submit again.
  - New submit: new score included in daily, group sum, and overall immediately.

### 4. [`api/src/lib/attempt-sweeper.ts`](api/src/lib/attempt-sweeper.ts)

- Keep auto-finalize of expired `in_progress` attempts (still required for timer expiry).
- Remove the `pastEnd` quiz scan and all `maybeReleaseLeaderboard` calls.

---

## API: dashboard ranks

### 5. [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts) (`GET /me/dashboard`)

- Remove `maybeReleaseLeaderboard`.
- Remove `leaderboardReleasedAt` gate on ranks.
- **Individual rank**: compute via `dailyIndividual` when `todayQuiz.dailyLeaderboardVisible` and the student has an authoritative submitted attempt for that quiz; else `null`.
- **Group rank**: compute via `dailyGroup` when `todayQuiz.dailyGroupLeaderboardVisible` and student has a group; else `null`.

This matches submitted-only daily: no rank on home until the student finishes.

---

## Frontend: align UX with instant boards

### 6. [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx)

- `pendingCopy`: only handle `no_quiz` (remove `before_end`, `active_attempts` copy).
- Use `updatedAt` (or `releasedAt` if aliased) for “Last updated …”.
- Empty daily board before first submit: friendly copy (“No submissions yet — rankings appear as students finish.”) instead of a pending warning.

### 7. [`admin/src/pages/admin/leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx)

- Remove the yellow pending banner for `before_end` / `active_attempts`.
- Same empty-state copy for zero submissions.
- KPI cards already derive from returned rows; with submitted-only daily, “Total participants” becomes “Submitted” count — relabel daily KPI from “Total participants” → **“Submitted”** (and keep group “With attempts” as-is).

### 8. [`student/src/pages/quiz-take.tsx`](student/src/pages/quiz-take.tsx)

- Replace post-submit text *“Leaderboard will be available after the quiz closes.”* with instant messaging + **View leaderboard** button (navigate to `/leaderboard`).
- On successful submit: invalidate React Query keys `['lb']` and dashboard query (e.g. `['dashboard']` or whatever [`home.tsx`](student/src/pages/home.tsx) uses) so navigating home/leaderboard shows fresh rank **without** adding polling or WebSockets.

### 9. [`student/src/pages/home.tsx`](student/src/pages/home.tsx)

- Update rank subtitle from “after the latest released board” → “today’s daily board” (or similar).

---

## Reports and exports

[`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts) already calls `dailyIndividual` / `dailyGroup` / `overall*` directly with no pending gate. Daily exports will automatically reflect submitted-only rows after the lib change. No report route edits unless export column labels need tweaking.

---

## Re-attempt behavior (production checklist)

| Step | Daily | Group | Overall |
|------|-------|-------|---------|
| Admin grants reattempt | Old score removed (non-authoritative) | Group total drops that score | Cumulative drops old quiz score |
| Student completes reattempt | New score ranked | Group total updated | Cumulative updated |

No extra logic beyond existing `isAuthoritative` filtering.

---

## Verification (must pass before merge)

Run `npx tsc --noEmit` in `api/`, `student/`, `admin/`.

Manual matrix:

1. **First submit** — Student A submits; refresh daily → A appears with rank 1; overall/group update if applicable.
2. **Second submit** — B submits higher score; refresh → ranks reorder (dense rank, ties share rank).
3. **Non-submitter** — Student C not on daily list; appears after submit.
4. **During active quiz** — Board updates while others still `in_progress`; no pending/403 (unless visibility flag off).
5. **Auto-submit** — Let timer expire; sweeper finalizes; refresh shows student on board.
6. **Reattempt** — Grant → student off board; resubmit → new score replaces old in all three boards.
7. **Visibility** — Student still gets 403 when `dailyLeaderboardVisible` is false; admin bypass unchanged.
8. **Exports** — Admin Excel/CSV for daily-individual matches on-screen rows.

---

## Files touched (summary)

| Area | Files |
|------|-------|
| Core logic | [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts) |
| Routes | [`api/src/modules/leaderboards/routes.ts`](api/src/modules/leaderboards/routes.ts), [`api/src/modules/attempts/routes.ts`](api/src/modules/attempts/routes.ts), [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts) |
| Sweeper | [`api/src/lib/attempt-sweeper.ts`](api/src/lib/attempt-sweeper.ts) |
| Student UI | [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx), [`student/src/pages/quiz-take.tsx`](student/src/pages/quiz-take.tsx), [`student/src/pages/home.tsx`](student/src/pages/home.tsx) |
| Admin UI | [`admin/src/pages/admin/leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx) |

No new dependencies. No WebSockets/SSE/polling.
