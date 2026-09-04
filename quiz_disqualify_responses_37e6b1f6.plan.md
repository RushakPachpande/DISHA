---
name: Quiz Disqualify Responses
overview: Add an admin-only Disqualify toggle on per-quiz attempt responses, a Responses tab (with list/header shortcuts), and exclude disqualified attempts from leaderboards and daily score recalculation while keeping the attempt visible for audit—including a Disqualified badge for mentors.
todos:
  - id: schema-migration
    content: Add QuizAttempt.disqualified (+ at/by) fields and new Prisma migration
    status: completed
  - id: scoring-filters
    content: Exclude disqualified from boardAttemptWhere, leaderboards, daily-score-engine, reports/score-history
    status: completed
  - id: api-endpoints
    content: GET responses + PATCH disqualify with audit + cache/daily refresh; mentor + student-detail payloads
    status: completed
  - id: admin-ui
    content: Quiz detail Responses tab, list/header shortcuts, per-row toggle + badges
    status: completed
  - id: mentor-ui
    content: Show Disqualified badge on mentor progress quiz roster
    status: completed
  - id: deploy-changelog
    content: Append deploy/CHANGES.md for migrate + rebuilds
    status: completed
isProject: false
---

# Quiz response Disqualify + Responses tab

## Decisions (locked)

- **Toggle:** admin only
- **Visibility:** Disqualified badge for admin (responses UI, student quiz tab) and mentors (group progress quizzes)
- **Entry points:** Responses shortcut on quiz list Actions + quiz manage PageHeader; Responses tab on manage page
- **Semantics:** keep attempt + raw score; exclude from boards/daily scores while disqualified; re-qualify restores scoring; does **not** unlock a new attempt (reattempt grant still required to wipe)

## Data model

New fields on `QuizAttempt` in [`api/prisma/schema.prisma`](api/prisma/schema.prisma) via a **new** migration (append-only):

- `disqualified Boolean @default(false)`
- `disqualifiedAt DateTime?`
- `disqualifiedByAdminId String?` → optional relation to `AdminUser` (SetNull on delete)
- Index supporting scoring filters, e.g. `@@index([quizId, isAuthoritative, disqualified])`

Do **not** reuse `isAuthoritative=false` (that collides with prune/reattempt and would change “already attempted” behavior).

## Scoring / leaderboard exclusion

Centralize in [`api/src/lib/resolve-quiz.ts`](api/src/lib/resolve-quiz.ts) by extending `boardAttemptWhere()`:

```ts
{ isAuthoritative: true, disqualified: false, status: { in: LEADERBOARD_ATTEMPT_STATUSES } }
```

Apply the same `disqualified: false` (alongside existing `isAuthoritative: true`) everywhere scores feed boards or daily performance:

- [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts)
- [`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts)
- [`api/src/lib/score-history.ts`](api/src/lib/score-history.ts)
- [`api/src/lib/reports-overview.ts`](api/src/lib/reports-overview.ts)
- [`api/src/lib/dashboard-reports.ts`](api/src/lib/dashboard-reports.ts)
- [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts)

**Leave as-is (still count as an attempt):** start-attempt “already attempted” check in [`api/src/modules/attempts/routes.ts`](api/src/modules/attempts/routes.ts) — only `isAuthoritative: true`.

**Exports:** keep listing disqualified attempts in [`api/src/lib/quiz-export.ts`](api/src/lib/quiz-export.ts) and add a **Disqualified** column (audit), but they already drop out of live/daily score math via the filters above.

```mermaid
flowchart LR
  adminToggle[Admin toggles Disqualify]
  attemptFlag[QuizAttempt.disqualified]
  boards[Leaderboards]
  daily[StudentDailyPerformance / GroupDailyPerformance]
  audit[AuditEvent + UI badge]
  adminToggle --> attemptFlag
  attemptFlag -->|"false only"| boards
  attemptFlag -->|"false only"| daily
  attemptFlag --> audit
```

## API

In [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts) (mirror assessments results):

1. **`GET /api/quizzes/admin/:id/responses`** — `requireAdmin`
   - List authoritative attempts for that quiz (`realStudentWhere`), with student, group, status, score/maxScore, submittedAt, `disqualified`, `disqualifiedAt`
   - Order by submittedAt desc

2. **`PATCH /api/quizzes/admin/:id/attempts/:attemptId/disqualify`** — `requireAdmin`
   - Body: `{ disqualified: boolean }` (Zod)
   - Set/clear `disqualified`, `disqualifiedAt`, `disqualifiedByAdminId`
   - `writeAudit` with action like `quiz.attempt.disqualify` / `quiz.attempt.requalify`
   - Then: `invalidateOverallIndividualCache()` + `scheduleDailyScoreRefresh(quiz.scheduledDate)`

Mentor visibility in [`api/src/modules/mentor/routes.ts`](api/src/modules/mentor/routes.ts) `GET /quizzes`: include `disqualified` on attempt select (still `isAuthoritative: true` so the row remains visible).

Student detail attempts payload (students routes / student-detail): include `disqualified` so admin student Quizzes tab can show a badge.

## Admin UI

### Responses tab + shortcuts

Refactor [`admin/src/pages/admin/quiz-detail.tsx`](admin/src/pages/admin/quiz-detail.tsx) to tabs (pattern from [`assessment-detail.tsx`](admin/src/pages/admin/assessment-detail.tsx)):

- **Overview / Questions** (existing content)
- **Responses** — table of that quiz’s attempts

Support `?tab=responses` so deep links work.

**PageHeader:** add **Responses** button that sets `?tab=responses` (alongside Close / Excel / CSV / Delete).

**Quiz list** [`admin/src/pages/admin/quizzes.tsx`](admin/src/pages/admin/quizzes.tsx): add **Responses** outline button next to Manage → `/admin/quizzes/:id?tab=responses` (stopPropagation on the actions cell).

### Per-row Disqualify toggle

On Responses table (and mobile card list if using `ResponsiveRecordList`):

- Columns: Student, Group, Status, Score, Submitted, Disqualified badge, Actions
- Action: **Disqualify** / **Re-qualify** toggle (`size="sm" variant="outline"`, destructive styling when disqualifying)
- Confirm dialog before toggle
- Optimistic/invalidate React Query keys for responses + any score-related caches as needed
- Show clear **Disqualified** Badge when flagged

Admin student Quizzes tab in [`student-detail.tsx`](admin/src/pages/admin/student-detail.tsx): show Disqualified badge when `attempt.disqualified`.

## Mentor UI

[`student/src/pages/mentor-progress.tsx`](student/src/pages/mentor-progress.tsx): when a student attempted and `disqualified`, show a **Disqualified** Badge (score can still display struck or with badge — badge is required; score display secondary). Mentors cannot toggle.

## Deploy / ops

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull → `api` `npm ci` → `npx prisma migrate deploy` → restart API → rebuild admin + student frontends.

## Out of scope

- Student-facing “you were disqualified” messaging
- Auto-granting reattempts on disqualify
- Chairman toggle (admin only)
- Editing existing migrations
