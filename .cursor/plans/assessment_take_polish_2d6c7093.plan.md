---
name: Assessment take polish
overview: Tighten Enneagram take/submit so reports exist only when every statement is answered, add admin Previous and re-attempt (continue vs start over), and polish statements, search, and student question chrome.
todos:
  - id: complete-report
    content: "Server: report only if all answered; submit 400 if incomplete; timer finalize keeps answers, resultJson null"
    status: completed
  - id: allow-previous
    content: Migration allowPrevious default false; admin switch; student hide Previous / require answer on Next
    status: completed
  - id: reattempt
    content: Admin re-attempt all/selected/one with continue vs restart; resume first unanswered; allow after window end
    status: completed
  - id: delete-statements
    content: Bulk/all statement delete API + Statements tab selection
    status: completed
  - id: search
    content: Debounce 1000ms on assessments list, statements, and results
    status: completed
  - id: set-no-chrome
    content: "Student take: SET / No. badges above statement, not on Yes/No"
    status: completed
  - id: dev-prune
    content: Dev-only prune assessments attempts + CLI + Dev Tools card
    status: completed
isProject: false
---

# Assessment take, re-attempt, and admin polish

Assumptions from your answers:

- **Submit** stays on the last statement only. The server refuses submit unless every statement has Yes/No. Timer expiry can still end an incomplete attempt — **no report**, answers kept.
- **Previous** is off by default. Admin can enable **Allow previous**. When it is off, **Next** requires the current statement to be answered.
- Re-attempt is admin-granted. Admin chooses **Continue from where they left** (keep answers, new timer) or **Start over** (wipe answers). Complete attempts only get Start over.

```mermaid
flowchart TD
  take[Student answers Yes/No]
  timer{Timer expired?}
  last{On last statement and all answered?}
  report[Persist resultJson and show report]
  incomplete[Finalize with no report keep answers]
  admin[Admin re-attempt]
  continuePath[Reopen in_progress keep responses]
  restartPath[Reopen in_progress wipe responses]

  take --> timer
  timer -->|yes incomplete| incomplete
  timer -->|no| last
  last -->|yes| report
  last -->|no| take
  incomplete --> admin
  report --> admin
  admin --> continuePath
  admin --> restartPath
```

## 1. No report unless complete

**Server** ([`api/src/lib/assessment-lifecycle.ts`](api/src/lib/assessment-lifecycle.ts)):

- Treat complete as: every active question has `answeredYes === true | false` (not null / missing).
- `finalizeAssessmentAttempt`: if incomplete, set `status` submitted/auto_submitted, `submittedAt`, **`resultJson: null`**. If complete, compute and store the Enneagram result as today.
- Manual `POST .../submit`: **400** unless complete. Copy: they must answer every statement.
- Timer / sweeper: still auto-finalizes; incomplete → no report.

**Presentation**: add `complete: boolean` on attempt payloads. `includeResult` only when complete and `resultVisible`. Hide **View report** in admin, mentor, and chairman when `result` is null.

**Student** ([`student/src/pages/assessment-take.tsx`](student/src/pages/assessment-take.tsx), list/home):

- Submit only on the last statement, disabled until all are answered.
- Incomplete finished state: “Time ran out. You answered X of Y. A report is created only when every statement is answered.” No radar. List shows **Incomplete**, not a report.

## 2. Allow previous (admin toggle)

New column on `Assessment`: `allowPrevious Boolean @default(false)` — **new Prisma migration** (do not edit the existing assessments migration).

- Admin create/settings: switch **Allow previous** (default off).
- Student take receives `allowPrevious`.
- Off: hide Previous; Next disabled until current Yes/No is saved.
- On: Previous works as today; Next can move without answering; Submit still blocked until all answered.

## 3. Re-attempt: all / selected / one student

Extend [`POST /api/assessments/:id/reset`](api/src/modules/assessments/routes.ts) (or rename to reattempt) body:

- `{ studentId }` or `{ studentIds }` or `{ all: true }`
- `{ mode: 'continue' | 'restart' }`

**Continue** (incomplete only): set `in_progress`, clear `submittedAt` / `resultJson`, **keep responses**, `deadlineAt = now + durationSeconds`. Skip already-complete rows and report how many were skipped.

**Restart**: wipe responses, same reopen + new timer, `resultJson` null. Use this for complete attempts.

Allow resume even if the assessment window has ended (admin grant). [`POST /:id/start`](api/src/modules/assessments/routes.ts) already resumes `in_progress`; keep that. Student list: **Resume** vs **Start over** after a grant.

**Admin Results tab** ([`admin/src/pages/admin/assessment-detail.tsx`](admin/src/pages/admin/assessment-detail.tsx)):

- Row checkboxes via [`useTableSelection`](admin/src/hooks/use-table-selection.ts) + [`TableSelectBar`](admin/src/components/table-select-bar.tsx) (same pattern as quiz questions).
- **Re-attempt selected** / **Re-attempt all** / per-row **Re-attempt**.
- Confirm dialog: Continue vs Start over (disable Continue when every selected attempt is complete).
- Incomplete badge from `complete` / answered count.

On resume, student take opens at the **first unanswered** statement.

## 4. Delete statements (selected / all)

API: keep `DELETE /:id/questions/:id`; add `POST /:id/questions/bulk-delete` `{ ids: string[] } | { all: true }` (cascade responses).

Statements tab: selection + **Delete selected**; **Delete all** with confirm. Chairman stays read-only.

## 5. Debounced search

Use [`useDebounce`](admin/src/hooks/use-debounce.ts) at **1000ms** (students/quizzes):

- Assessments list (today filters on every keystroke)
- Statements: Set, No., statement text
- Results: student name / email / group

## 6. Set and No. on the student take screen

Do not put Set/No. inside the statement paragraph or on the Yes/No controls.

Layout:

- Title + timer on the top row (unchanged).
- Progress as today.
- On the question **card**, a compact non-interactive header **above** the statement: muted badges `SET I` and `No. 4`, small type, left-aligned, extra gap before the statement and before Yes/No.

## 7. Dev prune assessment attempts

Follow reflections/leaderboards in [`api/src/lib/dev-prune.ts`](api/src/lib/dev-prune.ts):

- Target `assessments`: delete `assessmentResponse` + `assessmentAttempt`; keep definitions and statements.
- Include in `pruneAll` (and `pruneReports` if that wipe is meant to empty operational data).
- CLI `api/scripts/prune-assessments.ts` + `npm run prisma` script `prune:assessments`.
- Dev Tools card in [`admin/src/pages/admin/dev-tools.tsx`](admin/src/pages/admin/dev-tools.tsx) (already `import.meta.env.DEV` + API `NODE_ENV !== 'production'` + prune password).

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): migration (`allowPrevious`), API restart, student + admin rebuilds. No new env vars.
