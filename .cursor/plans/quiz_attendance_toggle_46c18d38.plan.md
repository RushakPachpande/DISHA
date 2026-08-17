---
name: Quiz attendance toggle
overview: Add a per-quiz “Require attendance marking?” toggle. When on, students must mark today’s attendance before starting that quiz; when off, that quiz can be started without attendance. The API enforces the rule; admin create/update and student start flows all honor it.
todos:
  - id: schema-migration
    content: Add Quiz.requireAttendance default true + new Prisma migration
    status: completed
  - id: api-enforce
    content: Persist flag on quiz create/update; enforce only on new attempt start; expose on /active and home
    status: completed
  - id: admin-toggle
    content: Add Require attendance marking? switch on quiz create and quiz-detail
    status: completed
  - id: student-gate
    content: Per-quiz attendance gate on quiz list and home
    status: completed
isProject: false
---

# Per-quiz attendance requirement

**Polarity (confirmed):** ON = require today’s attendance before a **new** start; OFF = skip the check for that quiz.

Default **`true`** so existing production quizzes keep today’s behavior (attendance required).

```mermaid
flowchart TD
  start[POST /api/attempts/start/:quizId]
  load[Load quiz]
  resume{In-progress attempt?}
  gate{quiz.requireAttendance?}
  marked{Today attendance present?}
  block[403 ATTENDANCE_REQUIRED]
  create[Create attempt]
  start --> load --> resume
  resume -->|yes| create
  resume -->|no| gate
  gate -->|false| create
  gate -->|true| marked
  marked -->|no| block
  marked -->|yes| create
```

## Schema

Add to `Quiz` in [api/prisma/schema.prisma](api/prisma/schema.prisma):

```prisma
requireAttendance Boolean @default(true) @map("require_attendance")
```

New append-only migration (do not edit existing files), e.g. `require_attendance_on_quizzes`, with `NOT NULL DEFAULT true`.

## API (server is the authority)

- [api/src/modules/quizzes/routes.ts](api/src/modules/quizzes/routes.ts): add `requireAttendance: z.boolean().optional()` to `quizSchema`. On create, persist `body.requireAttendance ?? true`. PATCH already spreads remaining body fields onto Prisma, so the flag updates on save. Include the field on `GET /active` quiz objects (alongside `attendanceMarkedToday`).
- [api/src/modules/attempts/routes.ts](api/src/modules/attempts/routes.ts): replace the unconditional `assertTodayAttendanceMarked` with `if (quiz.requireAttendance) await assertTodayAttendanceMarked(...)`. Resume of an in-progress attempt stays as today (returns before this gate).
- [api/src/modules/students/routes.ts](api/src/modules/students/routes.ts): add `requireAttendance` on the home `quiz` payload.

No change to the attendance marking flow itself.

## Admin UI

Reuse the existing Rules switches.

- [admin/src/pages/admin/quizzes.tsx](admin/src/pages/admin/quizzes.tsx): `FormState` + `emptyForm()` default `true`; `toForm` / `formPayload`; a `SwitchRow` on the **Rules** tab: **Require attendance marking?** Helper: students must mark today’s attendance before starting this quiz.
- [admin/src/pages/admin/quiz-detail.tsx](admin/src/pages/admin/quiz-detail.tsx): same field on the quiz edit form (checkbox next to shuffle), included in PATCH payload.

Preview copy on create can mention “attendance required” vs “attendance not required”.

## Student UI

Gate **per quiz**, not globally.

- [student/src/pages/quiz-list.tsx](student/src/pages/quiz-list.tsx): `QuizRow.requireAttendance`. Block start only when `quiz.requireAttendance && !attendanceMarkedToday`. Resume `in_progress` still navigates without the dialog (matches API). Keep the existing attendance dialog for blocked starts.
- [student/src/pages/home.tsx](student/src/pages/home.tsx): `quizNeedsAttendance` uses `quiz.requireAttendance` as well as `!attendanceMarkedToday`.

## Out of scope

- Data backfill (default `true` covers existing rows).
- Changing how attendance is marked or geofenced.
