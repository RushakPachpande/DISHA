---
name: Export question banks
overview: Add Admin/Super Admin question-bank export (round-trip Excel matching each sample/import format) for quizzes, reflections, and assessments—buttons beside existing Sample controls on each detail page.
todos:
  - id: api-quiz-export
    content: Add GET /api/quizzes/:id/questions/export.xlsx (import-shaped rows + program scope)
    status: completed
  - id: api-reflection-export
    content: Add GET /api/reflections/:id/questions/export.xlsx; scope reflection sample/import/export
    status: completed
  - id: api-assessment-export
    content: Add GET /api/assessments/:id/questions/export.xlsx (Set/No./Statement)
    status: completed
  - id: admin-buttons
    content: Add Export questions buttons on quiz, reflection, assessment detail toolbars
    status: completed
  - id: deploy-validate
    content: Update deploy/CHANGES.md and run npm run check
    status: completed
isProject: false
---

# Export question banks (quiz, reflection, assessment)

## Goal

Admins and Super Admins can download the current question bank as Excel in the **same column layout as Sample/Import**, so a file exported from one course quiz/reflection/assessment can be imported into another (combined-session reuse).

`requireAdmin` already covers both `admin` and `super_admin`. Enforce program scope on every new route.

## Scope (in)

| Entity | Detail page | Export shape (match import) |
|--------|-------------|-------------------------------|
| Quiz | [admin/src/pages/admin/quiz-detail.tsx](admin/src/pages/admin/quiz-detail.tsx) | `quiz`, `text`, `type`, `image`, `optionA`–`optionD`, `correct` |
| Reflection | [admin/src/pages/admin/reflection-detail.tsx](admin/src/pages/admin/reflection-detail.tsx) | `text`, `expectedAnswer` |
| Assessment | [admin/src/pages/admin/assessment-detail.tsx](admin/src/pages/admin/assessment-detail.tsx) | `Set`, `No.`, `Statement` |

## Scope (out)

- Results/attempt exports (already exist for quiz/reflection)
- Activity scores, chairman mappings, college-email samples (not question banks)
- Changing import parsers or sample templates

## API

Add next to each existing `questions/sample.xlsx` + `import` pair:

| Route | Module |
|-------|--------|
| `GET /api/quizzes/:id/questions/export.xlsx` | [api/src/modules/quizzes/routes.ts](api/src/modules/quizzes/routes.ts) |
| `GET /api/reflections/:id/questions/export.xlsx` | [api/src/modules/reflections/routes.ts](api/src/modules/reflections/routes.ts) |
| `GET /api/assessments/:id/questions/export.xlsx` | [api/src/modules/assessments/routes.ts](api/src/modules/assessments/routes.ts) |

Shared behavior:

- Auth: `requireAuth` + `requireAdmin` + `requireProgramScope()` (add scope on reflection sample/import/export for consistency with quiz/assessment)
- Load entity in program scope; load questions ordered as UI expects
- Build ExcelJS workbook with **exact import headers**
- Filename: `{safeName}-questions.xlsx` (or assessment/reflection equivalent)
- If zero questions: `400` with a clear message (Sample remains the empty template)

### Quiz row mapping

- `quiz` = destination quiz name (same stamp as sample)
- `text`, `type` from question
- `image` = stored path/URL if any (blank otherwise)
- `optionA`–`D` from options by `orderIndex` (first four)
- `correct` = letters of options with `isCorrect` (e.g. `B` or `A,C`)

### Reflection row mapping

- `text`, `expectedAnswer` from each `ReflectionQuestion`

### Assessment row mapping

- `Set`, `No.`, `Statement` from each assessment question (no separate answer key; bank is the importable unit)

## Admin UI

On each detail page’s questions toolbar, beside **Sample Excel / Sample template** and **Import**:

- Button label: **Export questions**
- Icon: same family as Sample (e.g. `Download` / `FileSpreadsheet`)
- Handler: `api` blob download of the new endpoint (mirror `onSampleDownload`)
- Disabled or toast when the loaded question list is empty
- Visible to any admin who can already see Sample/Import (no new role gate)

Do **not** put this on list pages or next to results Export (different purpose).

## Deploy

Newest-first entry in [deploy/CHANGES.md](deploy/CHANGES.md): api restart + admin rebuild.

## Validation

Large/cross-app change → run `npm run check` (or `verify` if feasible) after implementation.
