---
name: Fix leaderboard gaps
overview: Students are missing from the daily leaderboard because the board only includes submitted/auto-submitted attempts, while admin metrics count started (in-progress) attempts too. Fix by including live in-progress rows with partial scores, reconciling stale DB attempts, and correcting IST-based quiz resolution so the right quiz is selected.
todos:
  - id: ist-quiz-resolve
    content: Add ist-date helper and fix resolveQuizId / dashboard today-quiz selection to IST + attempt-aware fallback
    status: completed
  - id: daily-in-progress
    content: Refactor dailyIndividual/dailyGroup to attempt-first, include in_progress with live partial scores
    status: completed
  - id: reconcile-script
    content: Extract rescoreAttempt and add reconcile-leaderboard.ts script + npm script
    status: completed
  - id: ui-leaderboard
    content: Update student/admin leaderboard UI for in-progress status, KPI labels, optional quiz picker
    status: completed
  - id: verify-fix
    content: Run reconcile script against DB, tsc all apps, verify started vs board counts match
    status: completed
isProject: false
---

# Fix missing leaderboard rows

## Root causes (from code review)

Three separate issues explain “attempted in admin but not on leaderboard”:

```mermaid
flowchart TD
  adminDash[Admin dashboard counts authoritative attempts] --> started["started = all attempts incl. in_progress"]
  dailyLB[dailyIndividual] --> submittedOnly["only submitted + auto_submitted"]
  started --> gap[Gap: in_progress students missing]
  resolveQuiz[resolveQuizId uses server-local midnight] --> wrongQuiz[May pick empty today quiz vs quiz with attempts]
  ist[Quizzes validated in IST via ymdIst] --> tzMismatch[Date boundary mismatch in prod UTC]
```

| Source | Counts as “attempted” | Leaderboard includes? |
|--------|----------------------|------------------------|
| Admin reports dashboard ([`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts) L118) | Any authoritative attempt with `status !== in_progress` for “completed”; **all** authoritative for “started” | No |
| Daily leaderboard ([`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts)) | Only `submitted` / `auto_submitted` | Yes (submitted-only filter) |

You confirmed **in-progress attempts should appear on the live board**. That is the primary fix.

Secondary fixes: **IST date resolution** (program uses IST in [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts)) and a **one-time DB reconcile** to finalize expired attempts and rescore stale rows.

---

## 1. Include in-progress attempts on daily boards

### [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts)

**Add** attempt statuses constant:

```ts
const leaderboardStatuses = ['in_progress', 'submitted', 'auto_submitted'] as const;
```

**Add** `computeLiveScore(responses)` — sum `marks` (or 1) for responses where `isCorrect === true`. Used when `status === 'in_progress'`.

**Refactor `dailyIndividual(quizId)`** to be **attempt-first** (not student-first):

- Query authoritative attempts for the quiz with `status in leaderboardStatuses`, include `student` (+ group/specialization) and `responses`.
- Skip inactive students (`student.isActive === false`).
- For each row:
  - `score`: finalized `attempt.score` if submitted/auto_submitted; else `computeLiveScore(responses)`
  - `attempted: true` (all rows are on the board)
  - `status`: attempt status (`in_progress` | `submitted` | `auto_submitted`)
- Sort + dense rank (unchanged contract: score desc → name → id).
- **Remove** the `.filter(r => r.attempted)` submitted-only filter.

**Update `dailyGroup(quizId)`**:

- Include groups with any member on the daily individual board (including in-progress).
- `attemptedCount` = members on board for that group; `score` = sum of member scores (partial scores count).

**Update `latestDailyUpdate(quizId)`**:

- Use `max(startedAt)` or `max(updatedAt)` across all authoritative board-eligible attempts, not only `submittedAt` (in-progress rows have no submit time yet).

### [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts)

Dashboard rank: student appears once they have an authoritative attempt in any board-eligible status (including `in_progress`), not only after submit.

---

## 2. Fix “today’s quiz” resolution (IST + wrong quiz)

### New helper [`api/src/lib/ist-date.ts`](api/src/lib/ist-date.ts)

Extract IST calendar helpers (reuse pattern from `ymdIst` in quizzes routes):

- `istDayBounds()` → `{ start, end }` for current IST calendar day as UTC `Date` range for Prisma `@db.Date` queries
- `istYmd(d)` → `YYYY-MM-DD` in Asia/Kolkata

### [`api/src/modules/leaderboards/routes.ts`](api/src/modules/leaderboards/routes.ts) — `resolveQuizId`

Replace `start.setHours(0,0,0,0)` with `istDayBounds()`.

Improve selection when multiple quizzes exist:

1. Prefer **today’s IST quiz with the most recent authoritative board-eligible attempt** (join/count on attempts).
2. Else today’s published/closed quiz by latest `startsAt` (current behavior).
3. Else latest published/closed quiz **with attempts**.
4. Else latest by `scheduledDate`.

Apply same IST bounds in:

- [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts) (dashboard today quiz)
- [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts) (admin dashboard “today” metrics)

---

## 3. DB reconcile script (run once on your environment)

### New [`api/scripts/reconcile-leaderboard.ts`](api/scripts/reconcile-leaderboard.ts)

One-shot maintenance (npm script `reconcile:leaderboard`):

1. **Finalize expired** — all `in_progress` where `deadlineAt <= now` → call existing `finalizeAttempt(id, true)`.
2. **Rescore finalized** — all `submitted` / `auto_submitted` authoritative attempts → recompute score from responses (extract shared `rescoreAttempt()` from [`api/src/lib/attempt-lifecycle.ts`](api/src/lib/attempt-lifecycle.ts)).
3. **Print diagnostics** — counts by quiz/status/isAuthoritative, list attempts excluded (inactive student, non-authoritative, wrong quiz).

Run after deploy:

```bash
cd api && npx tsx scripts/reconcile-leaderboard.ts
```

No schema migration.

---

## 4. Frontend updates

### [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx)

- Empty copy: “No attempts yet — rankings appear as students start the quiz.”
- Optional: muted “In progress” sublabel when `status === 'in_progress'` (if API returns status).

### [`admin/src/pages/admin/leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx)

- Relabel daily KPI **Submitted** → **On board** (includes in-progress).
- Table “Attempted” column: show `In progress` / `Submitted` from `status`.
- Empty copy aligned with student page.

### [`admin/src/pages/admin/leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx) — quiz selector (recommended)

Add optional quiz dropdown populated from `GET /api/quizzes` (admin list), pass `?quizId=` to daily endpoints so the live screen can target the quiz students are actually taking when multiple exist.

---

## 5. Verification

```bash
npx tsc --noEmit   # in api/, student/, admin/
cd api && npx tsx scripts/reconcile-leaderboard.ts
```

Manual checks:

1. Student **starts** quiz (no submit) → refresh daily board → appears with partial score.
2. Student **submits** → rank/score updates immediately.
3. Student **timer expires** → sweeper/reconcile finalizes → still on board with final score.
4. Admin dashboard “started” count aligns with daily board row count.
5. Reattempt grant → old score removed; in-progress/new submit reflected.
6. IST: quiz scheduled for today (IST) resolves correctly regardless of server TZ.

---

## Files to change

| File | Change |
|------|--------|
| [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts) | In-progress rows, live partial score, attempt-first query |
| [`api/src/lib/attempt-lifecycle.ts`](api/src/lib/attempt-lifecycle.ts) | Extract `rescoreAttempt()` for reconcile |
| [`api/src/lib/ist-date.ts`](api/src/lib/ist-date.ts) | New IST day bounds helper |
| [`api/src/modules/leaderboards/routes.ts`](api/src/modules/leaderboards/routes.ts) | IST + smarter `resolveQuizId` |
| [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts) | IST today quiz + rank for in-progress |
| [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts) | IST today bounds |
| [`api/scripts/reconcile-leaderboard.ts`](api/scripts/reconcile-leaderboard.ts) | One-time finalize + rescore |
| [`api/package.json`](api/package.json) | `"reconcile:leaderboard"` script |
| [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx) | Copy + in-progress label |
| [`admin/src/pages/admin/leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx) | KPI/table/empty copy + quiz selector |
