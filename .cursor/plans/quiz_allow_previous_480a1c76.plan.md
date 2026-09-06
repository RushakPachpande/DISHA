---
name: Quiz allow previous
overview: "Add a per-quiz `allowPrevious` setting (default off), mirroring assessments: admin toggle on create/manage, expose it to students, hide Previous when off, and warn in the quiz start dialog that moving on is final."
todos:
  - id: schema-migrate
    content: Add Quiz.allowPrevious to Prisma + new migration
    status: completed
  - id: api-wire
    content: Wire quizSchema create/list + attempt serializer + clone scripts
    status: completed
  - id: admin-ui
    content: Add toggle on quiz-detail settings and quizzes create Rules tab
    status: completed
  - id: student-ui
    content: Start-dialog warning + hide Previous / gate Next in quiz-take
    status: completed
  - id: deploy-validate
    content: Update deploy/CHANGES.md and run npm run check
    status: completed
isProject: false
---

# Per-quiz Allow Previous

Mirror assessment behavior: each quiz stores its own flag; default **false** (no going back). Navigation enforcement stays **client-side** like assessments (no new answer-API locks).

## Data model

In [`api/prisma/schema.prisma`](api/prisma/schema.prisma) on `Quiz`, add:

```prisma
allowPrevious Boolean @default(false) @map("allow_previous")
```

Create a **new** migration (immutable migrations — do not edit old SQL), e.g. `npx prisma migrate dev --name quiz_allow_previous` from `api/`.

## API

In [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts):

- Add `allowPrevious: z.boolean().optional()` to `quizSchema`
- On create: `allowPrevious: body.allowPrevious ?? false`
- On PATCH: included via existing `...rest` once it is on the schema
- Student quiz list mapping (~line 398): include `allowPrevious: q.allowPrevious`
- Admin list/detail already return full quiz via `withIstWindow` / Prisma row — field appears automatically after schema generate

In [`api/src/modules/attempts/routes.ts`](api/src/modules/attempts/routes.ts) attempt serializer (~line 392): add `allowPrevious: attempt.quiz.allowPrevious` so take UI does not depend only on list cache.

Update quiz clone creates in [`api/prisma/seed-dummy-data.ts`](api/prisma/seed-dummy-data.ts) and [`api/prisma/backfill-clone-per-college.ts`](api/prisma/backfill-clone-per-college.ts) to copy `allowPrevious` (same pattern as other quiz flags).

## Admin UI

**Manage settings** — [`admin/src/pages/admin/quiz-detail.tsx`](admin/src/pages/admin/quiz-detail.tsx):

- Extend `Quiz` / `QuizForm` / `toQuizForm` / `quizPayload` with `allowPrevious` (default `false`)
- In settings form, add a control after require-attendance (match assessment copy):

  - Label: **Allow previous**
  - Description: Students can go back to earlier questions.
  - Control: Switch in bordered label (same pattern as assessment settings) so it matches the UI you pointed at

**Create quiz** — [`admin/src/pages/admin/quizzes.tsx`](admin/src/pages/admin/quizzes.tsx):

- Add `allowPrevious: false` to form defaults, payload, and a `SwitchRow` on the **Rules** tab (alongside shuffle / attendance)

## Student UI

**Start dialog** — [`student/src/pages/quiz-list.tsx`](student/src/pages/quiz-list.tsx):

- Add `allowPrevious` to `QuizRow`
- When `prestart && !prestart.allowPrevious`, add a rules bullet, e.g.: *Once you move to the next question, your answer is final and you cannot return to earlier questions.*

**Take flow** — [`student/src/pages/quiz-take.tsx`](student/src/pages/quiz-take.tsx):

- Add `allowPrevious` to `Attempt` type; read from attempt payload
- Hide **Previous** when `!allowPrevious` (same as [`assessment-take.tsx`](student/src/pages/assessment-take.tsx))
- When `!allowPrevious`, disable **Next** until the current question has a selection (`selectedOptionIds.length > 0`), matching assessment’s `canGoNext`

Home only links to `/quiz`; no separate start dialog there.

```mermaid
flowchart LR
  AdminToggle[Admin quiz settings] --> ApiQuiz[Quiz.allowPrevious]
  ApiQuiz --> ListAPI[Student quiz list]
  ApiQuiz --> AttemptAPI[Attempt payload]
  ListAPI --> StartDialog[Start dialog warning if off]
  AttemptAPI --> TakeUI[Hide Previous / gate Next]
```

## Deploy

Newest-first entry in [`deploy/CHANGES.md`](deploy/CHANGES.md): migrate deploy, API restart, rebuild student + admin.

## Validation

Cross-app schema + API + both frontends → run `npm run check` (or `verify`) after implementation.