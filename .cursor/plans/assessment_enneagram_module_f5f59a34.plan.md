---
name: Assessment Enneagram Module
overview: "Add a generic Assessment module (no correct answers, no leaderboard impact) with Enneagram as the first type: 81 Yes/No items, server-side Yes-counts, radar chart, and Prominent/Dominant/Neutral analysis visible to the student, their mentor, admin, and chairman."
todos:
  - id: schema-engine
    content: Add Assessment Prisma models + Enneagram engine (readings, P/D/Neutral, overlap rule) and persist resultJson on submit
    status: completed
  - id: api-lifecycle
    content: "API: admin CRUD/import, student start/save/submit, timer auto-submit, admin reset; no leaderboard/daily-score hooks"
    status: completed
  - id: student-ui
    content: Student tab, list/take (Yes/No + overall timer), result report with radar chart
    status: completed
  - id: admin-ui
    content: Admin Assessments nav, question import, publish/close, per-student reports
    status: completed
  - id: mentor-chairman
    content: Mentor group reports + chairman/admin view-all (reports or read-only list)
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for migration, deps, restart, and frontend rebuilds
    status: completed
isProject: false
---

# Assessment module (Enneagram first)

## What I understand

**Assessment is a new first-class module**, sibling to Quiz and Reflection — not a quiz variant. Students answer items for evaluation and calculated profiles. There is **no expected/correct answer**, **no marks**, and **no daily-score or leaderboard impact**.

**Enneagram is the first assessment type** inside a framework that can later add other instruments (DISC, etc.) without rewriting take/admin/report plumbing.

From the attached Enneagram docs:

- **81 Yes/No statements**, grouped as SET I–IX, 9 questions each.
- Each statement maps to one of **9 types**. Score for a type = **count of Yes** for that type (No / blank do not add).
- Type labels: 1 Perfectionist, 2 Helper, 3 Achiever, 4 Creative, 5 Observer, 6 Trouble Shooter, 7 Optimist, 8 Boss, 9 Mediator.
- **Report:** name + date, 9 Yes-counts + grand total, **9-axis radar chart**, then analysis:
  - **Prominent (highest):** P0 = max count; P1/P2/P3 = types whose count equals P0−1 / P0−2 / P0−3. Empty band = **Nil**.
  - **Dominant (lowest):** D0 = min count; D1/D2/D3 = D0+1 / D0+2 / D0+3 (same Nil rule). The form uses “Dominant” for the **lowest** scores.
  - **Neutral:** types not in any Prominent or Dominant band.
- Footer **Personality Role vs Type Matrix** is not in the images — **out of this pass** unless you supply that sheet.

**Decisions already confirmed**

- Generic Assessment framework now; Enneagram is the first shipped type.
- Independent of scores / leaderboards / daily performance.
- Student sees their own report after submit. Mentor sees their group. Admin and chairman see everyone.
- **Configurable overall timer** (not per question). Enneagram example: 20 minutes.

**Not in the platform today:** no Assessment/Enneagram models, APIs, or UI. Closest take-flow to copy is Quiz ([`api/prisma/schema.prisma`](api/prisma/schema.prisma) `Quiz` / `QuizAttempt`, [`api/src/modules/attempts/`](api/src/modules/attempts/), [`student/src/pages/quiz-take.tsx`](student/src/pages/quiz-take.tsx)); closest “non-MCQ evaluation” sibling is Reflection. Do **not** reuse `QuestionOption.isCorrect` or `scoreMcq`.

---

## Architecture

```mermaid
flowchart LR
  studentApp[Student app] -->|HTTP| api[API]
  adminApp[Admin app] -->|HTTP| api
  mentorApp[Mentor portal in student app] -->|HTTP| api
  api --> db[(Postgres)]
  api --> engines[Type engines]
  engines --> enneagram[Enneagram engine]
```

- **API owns** questions, attempts, Yes/No persistence, timer/auto-submit, and **all analysis**. Frontends only render the result payload.
- **Type engine plugin:** `Assessment.type` selects an engine (first: `enneagram`). Future types add an engine + question kind, not a second module.
- **Result snapshot** stored on submit (`resultJson`) so reports stay stable; responses remain the source of truth for recompute if needed.

### Data model (new tables only)

- `Assessment`: `name`, `type` (`enneagram` now), `status` (`draft` | `published` | `closed`), `scheduledDate`, `startsAt`, `endsAt`, `durationSeconds` (overall timer), `requireAttendance` (configurable, default **false**), `resultVisible` (student report, default **true**), no leaderboard/score flags.
- `AssessmentQuestion`: `text`, `setKey` (e.g. `SET I`), `questionNo`, `dimensionKey` (`"1"`–`"9"` for Enneagram), `kind` (`yes_no` now), `orderIndex`, `active`. **No correct-answer field.**
- `AssessmentAttempt`: one authoritative attempt per student per assessment; `startedAt`, `deadlineAt`, `status` (`in_progress` | `submitted` | `auto_submitted`), `resultJson`.
- `AssessmentResponse`: unique `(attemptId, questionId)`, `answeredYes` boolean or null if unanswered.

Reuse quiz patterns: start/resume, save-as-you-go, sweeper auto-submit on `deadlineAt`, admin reset (wipe attempt so the student can retake). **No shuffle by default** for Enneagram (set order matters).

### Enneagram engine (server)

Input: 9 Yes-counts. Output matching the paper report:

1. Readings + total Yes.
2. P0 = max, D0 = min; fill P1–P3 / D1–D3 by **exact count**; missing count → Nil.
3. Neutral = types in neither band.
4. **Overlap** (when max−min ≤ 3): a type in both bands is **Prominent only** (highest-count identity wins). Neutral is the remainder.

Radar values = the 9 counts. Axes labeled with type names.

---

## Product surfaces

**Student** ([`student/src/App.tsx`](student/src/App.tsx), [`student-shell.tsx`](student/src/components/student-shell.tsx))

- New tab + list/take/result routes (mobile-first).
- Take UI: statements with Yes/No, grouped by set, overall countdown, persist each answer, submit or auto-submit.
- After submit: report — readings table, radar chart, Prominent / Dominant / Neutral.
- Home: optional “today’s assessment” card (like today’s quiz), **not** mixed into performance points.

**Admin** ([`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx) Main nav)

- `/admin/assessments` list + detail: create, import questions, publish/close, duration, window, attendance toggle.
- Per-assessment results: completion + full report per student. Export later if needed; v1 is on-screen + downloadable snapshot of the report payload.
- Excel import columns aligned to your sheet: Set, Question No, Statement, Type (1–9). If Type is omitted, derive from SET I→1 … SET IX→9.

**Mentor** ([`student/src/pages/mentor-progress.tsx`](student/src/pages/mentor-progress.tsx), [`api/src/modules/mentor/routes.ts`](api/src/modules/mentor/routes.ts))

- Progress tab: group completion.
- Open a student’s Enneagram report (same payload as admin).

**Chairman**

- View-only: results via Reports and/or read-only assessments list. Extend [`chairmanCanAccess`](admin/src/pages/admin/layout.tsx) if a dedicated results route is used. No CRUD.

---

## Implementation sketch

1. Prisma models + **new** migration; mount `/api/assessments` in [`api/src/app.ts`](api/src/app.ts).
2. `api/src/lib/assessment-engines/enneagram.ts` + registry; attempt lifecycle (timer/sweeper) parallel to quiz, **without** scoring hooks into [`daily-score-engine.ts`](api/src/lib/daily-score-engine.ts) or leaderboards.
3. Admin CRUD/import + student take/report. Radar: add shadcn Chart / **recharts** separately in `student/` and `admin/` (no shared package). No chart library exists today.
4. Mentor + chairman read paths; student-detail assessment tab for admin.
5. [`deploy/CHANGES.md`](deploy/CHANGES.md): migrate, `npm ci` in api/student/admin, API restart, rebuild frontends.

Do **not** invent the 81 copyrighted statements. Admin imports your Excel. Local seed can use a tiny dummy Enneagram (e.g. 9 items) for development.

---

## Assumptions (call out if wrong)

- Same scheduling window as quizzes (`scheduledDate` + `startsAt`/`endsAt`).
- One attempt; admin can reset.
- Unanswered items count as not-Yes; timer expiry auto-submits.
- Role vs Type matrix is **not** in this pass.
- Each question has an explicit `dimensionKey`; SET is grouping for UI/import, not the only mapping.

## Still needed from you before/during build

- The **full 81-question spreadsheet** (and confirmation that Type = SET number, or a Type column).
- Student tab label (e.g. “Assessment” vs “Enneagram”).
- Whether `requireAttendance` should default on for Enneagram (plan: **off**).
