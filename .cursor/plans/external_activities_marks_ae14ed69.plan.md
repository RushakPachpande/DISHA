---
name: External Activities Marks
overview: Add an Activities domain (Prisma + API + Admin + Student + Reports) that records externally awarded individual/group marks, integrates into the existing overall leaderboard with the correct quiz vs activity separation, and supports template-based Excel/CSV validate-then-commit import.
todos:
  - id: schema
    content: Add Activity + score models and new Prisma migration
    status: completed
  - id: api-crud-scores
    content: Create /api/activities CRUD + score upsert/delete + mount router
    status: completed
  - id: api-import-export
    content: Templates, validate/commit import, score export
    status: completed
  - id: leaderboard
    content: Refactor overallIndividual/overallGroup for quiz vs activity separation
    status: completed
  - id: reports
    content: Add activity report export types + admin Reports UI labels
    status: completed
  - id: admin-ui
    content: Nav, routes, activities list + detail with import wizard
    status: completed
  - id: student-ui
    content: Dashboard performance payload + home breakdown (visibility filtered)
    status: completed
  - id: verify
    content: Typecheck and run acceptance scenarios from requirement DoD
    status: completed
isProject: false
---

# External Activities & Marks

Extension of the existing Induction platform per [PGDM_Induction_External_Activities_Requirement_for_Cursor_Composer.md](PGDM_Induction_External_Activities_Requirement_for_Cursor_Composer.md). No second leaderboard; no host accounts; no student submissions.

## Locked design decisions

| Decision | Choice |
|----------|--------|
| Score storage | New tables `Activity`, `IndividualActivityScore`, `GroupActivityScore` (no existing generic score model) |
| Enums | Snake_case like Quiz: `ActivityType` `individual` \| `group`; `ActivityStatus` `draft` \| `active` \| `completed` |
| Soft-delete | None (project uses `active`/`status`, not `deletedAt`). Hard-delete activity only when score count is 0; otherwise set `status = completed` |
| Daily LBs | Unchanged (quiz-only). Activities feed **overall** only |
| Group overall formula | **Must change** — see below |
| Import | Two-step `validate` → preview → `commit` (transactional upsert); not quiz’s one-shot import |
| Templates | Prefill real student emails / group codes |
| Eligible entities | `Student.isActive` / `Group.active` |
| Student UI | Extend home performance via `/me/dashboard` (no new student nav tab) |
| Tests | No Jest suite in repo — cover with API typecheck + manual acceptance from §40 |

## Critical leaderboard change

Today [`overallGroup()`](api/src/lib/leaderboard.ts) sums `overallIndividual()` member scores. After activities, that would incorrectly put **individual activity points into group totals**.

Required:

```text
Individual Total = quizPoints + individualActivityPoints
Group Total      = quizGroupPoints + groupActivityPoints
```

where `quizGroupPoints` = sum of members’ **quiz** points only (not full individual totals).

Implementation in [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts):

- Refactor `overallIndividual` to compute `quizPoints`, `activityPoints`, `score` (= sum), keep existing `assignRanks` / tie behaviour.
- Rewrite `overallGroup` to: sum members’ `quizPoints` + sum of `GroupActivityScore` where `activity.countsForLeaderboard` and type `group`.
- Daily functions stay as-is.
- Leaderboard is compute-on-read (current pattern); score writes do not need a separate aggregation table.

```mermaid
flowchart LR
  quizAttempts[QuizAttempts] --> indTotal[IndividualTotal]
  indScores[IndividualActivityScores] --> indTotal
  quizAttempts --> quizGroup[QuizGroupPoints]
  grpScores[GroupActivityScores] --> grpTotal[GroupTotal]
  quizGroup --> grpTotal
```

## Phase 1 — Database

Update [`api/prisma/schema.prisma`](api/prisma/schema.prisma) + **new** migration only:

- `Activity`: id, name, description?, type, maxMarks, activityDate (`@db.Date`), status, countsForLeaderboard (default true), visibleToStudents (default true), timestamps; relations to both score tables; indexes on type/status/date.
- `IndividualActivityScore`: unique `(activityId, studentId)`, marks (Int or Decimal — use **Int** if marks are whole numbers like quizzes; use **Float** only if hosts need fractions — default **Int** to match quiz scores), remarks?, Cascade on activity/student.
- `GroupActivityScore`: unique `(activityId, groupId)`, same marks/remarks pattern.

Wire relations on `Student` and `Group`.

## Phase 2 — API module

New [`api/src/modules/activities/routes.ts`](api/src/modules/activities/routes.ts), mount in [`api/src/app.ts`](api/src/app.ts) as `/api/activities`.

**Admin CRUD** (`requireAuth` + `requireAdmin`):

- `GET/POST /` — list (search/filter type/status) + create
- `GET/PUT /:id` — detail (include score counts); PUT enforces: type immutable if scores exist; maxMarks decrease rejected if any score > new max; status transitions free among draft/active/completed
- `DELETE /:id` — only if zero scores; else 409 suggesting complete/archive

**Scores**:

- `GET /:id/scores` — all students (individual) or groups (group) with marks/status; search
- `PUT /:id/scores/:entityId` — upsert authoritative marks + optional remarks; type mismatch → 400; bounds `0..maxMarks`
- `DELETE /:id/scores/:entityId` — hard-delete score row

**Import/export** (reuse ExcelJS + multer memory pattern from [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts)):

- `GET /:id/template.xlsx` and `/:id/template.csv` — columns per type (`Student Email|Marks|Remarks` or `Group Code|Marks|Remarks`), prefilled identifiers
- `POST /:id/import/validate` — parse, validate, **no DB writes**; return valid rows + errors (duplicates in-file = error)
- `POST /:id/import/commit` — body = confirmed valid rows; `prisma.$transaction` upserts; return `{ created, updated, errors }`
- `GET /:id/export?format=xlsx|csv` — via [`sendTabularExport`](api/src/lib/tabular-export.js)

Helpers: prefer thin `api/src/lib/activity-scores.ts` for bounds/type checks and import row validation (keep routes readable).

**Student** (either on activities router or students router):

- Extend [`GET /api/students/me/dashboard`](api/src/modules/students/routes.ts) with `performance: { quizPoints, activityPoints, total, overallRank, activities: [{ id, name, marks, maxMarks }] }` where activities list is filtered to `visibleToStudents` and type `individual` only.

## Phase 3 — Leaderboard + reports

- Update [`overallIndividual` / `overallGroup`](api/src/lib/leaderboard.ts) as above; expose `quizPoints` / `activityPoints` on rows for admin/reports.
- Extend [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts) export `type`s:
  - `activity-marks`
  - `student-performance` (quiz / individual activity / total / rank)
  - `group-performance`
  - `activity-performance` (optional `activityId` query; ranked within that activity)
- Wire labels in [`admin/src/pages/admin/reports.tsx`](admin/src/pages/admin/reports.tsx).

Existing overall exports (`overall-individual` / `overall-group`) automatically pick up new totals once leaderboard helpers change; enrich columns with quiz/activity breakdown when cheap.

## Phase 4 — Admin UI

Mirror Quizzes patterns ([`quizzes.tsx`](admin/src/pages/admin/quizzes.tsx) / quiz-detail):

- Nav: insert Activities between Quizzes and Leaderboards in [`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx)
- Routes in [`admin/src/App.tsx`](admin/src/App.tsx): `activities`, `activities/:id`
- New pages:
  - `admin/src/pages/admin/activities.tsx` — list, search, type/status filters, create/edit sheet, ResponsiveRecordList
  - `admin/src/pages/admin/activity-detail.tsx` — header, score coverage, searchable scores, manual edit dialog, delete score, import wizard (upload → preview → confirm), export buttons, template download

Reuse: `PageHeader`, `ResponsiveRecordList`, `ConfirmDialog`, `Sheet`, sonner toasts, existing date pickers.

## Phase 5 — Student UI

- Extend [`student/src/pages/home.tsx`](student/src/pages/home.tsx) (and `ProgramHero` only if needed) with a compact performance block: quiz / activity / total / overall rank + optional per-activity lines from dashboard payload.
- Do not add Activities to student shell tabs.
- Hidden activities never appear in the API payload (server-enforced).

## Explicit non-goals

Host/invigilator accounts, student activity forms, auto/normalized/weighted scoring, attendance points, badges, second leaderboard app, changes to quiz/attendance/auth/group-selection/re-attempt except leaderboard overall math.

## Verification (after implement)

- `npx prisma migrate` + generate; `tsc` on api/admin/student
- Manual: create individual + group activities; manual score; import validate/commit upsert; group marks do not add to individuals; `countsForLeaderboard=false` excluded from overall; `visibleToStudents=false` absent from student API; type/max guards; reports export; daily LB still quiz-only
- Do not start/kill user-owned ports 3001/5173/5174
