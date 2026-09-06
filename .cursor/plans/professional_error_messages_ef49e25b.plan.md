---
name: Professional Error Messages
overview: Upgrade all user-facing errors (admin + student) so they clearly state what went wrong, where, and how to fix it—with deepest investment in spreadsheet imports—while preserving existing success paths, soft-vs-hard import semantics, and API shapes except intentional assessment diagnosis and multer 400 fixes.
todos:
  - id: plumbing
    content: Add user-facing-error helper; fix multer AppError 400; improve Zod/Multer/Prisma errorHandler copy
    status: completed
  - id: imports-api
    content: Enrich all spreadsheet import issues (sheet row, column, fix); assessment collect-all + IMPORT_VALIDATION_FAILED with issues, no write
    status: completed
  - id: imports-admin-ui
    content: Assessment import result dialog + ensure other import dialogs display long issue lines cleanly
    status: completed
  - id: apperror-pass
    content: Rewrite vague AppError messages across api modules; keep clear ones; no behavior changes
    status: completed
  - id: client-fallbacks
    content: "Admin + student: prefer ApiError.message; replace weak toast/page fallbacks"
    status: completed
  - id: validate-deploy
    content: npm run check/verify; newest-first deploy/CHANGES.md for api/admin/student
    status: completed
isProject: false
---

# Professional, actionable user-facing errors

## Decisions (locked)

- **Scope:** Admin + student, every user-facing failure path.
- **Assessment import:** Collect **all** row/header issues; **import nothing** if any issue exists; show a quiz-style issues dialog (not toast-only).
- **Contract:** Keep `{ error, code?, … }` and soft-import `issues: string[]`. Enrich **message text** and put `issues` on hard failures via `AppError.details`. Do **not** switch to RFC 9457 `application/problem+json` (would risk client breakage).
- **Safety:** Never leak stack traces, Prisma internals, or raw DB field dumps. 500s stay generic on the wire; log server-side only.

## Professional message standard

Every user-visible failure should answer:

1. **What** failed (resource / action)
2. **Where** (Excel sheet row + column name when import-related; field name for forms)
3. **Why** (invalid value / missing / conflict) — include the bad value only when safe (not secrets)
4. **How to fix** (expected format + short example)

Example target copy:

> Sheet row 14, column “Correct”: “X” is not a valid option letter. Use letters that match filled options (e.g. A, B or A,C for multi-select).

Shared formatter on the API only (server authority): new helper module [`api/src/lib/user-facing-error.ts`](api/src/lib/user-facing-error.ts) with `formatImportIssue({ sheetRow, column?, value?, problem, expected?, example? })` and `summarizeImportFailure(count)`.

```mermaid
flowchart LR
  upload[Upload or action] --> api[API validates]
  api -->|soft import| soft["200 + issues string array"]
  api -->|hard fail| hard["4xx AppError + optional issues"]
  soft --> ui[Admin/Student shows message]
  hard --> ui
```

## Phase 1 — Error plumbing (behavior-safe fixes)

**Files:** [`api/src/lib/errors.ts`](api/src/lib/errors.ts), all multer `fileFilter`s (quizzes / assessments / reflections / activities / students / chairman).

1. **Multer file reject → 400:** Replace `cb(new Error('Only Excel…'))` with `cb(new AppError(400, '…detailed…'))` so clients no longer see **500 Internal server error** for wrong file types. Message: allowed extensions, what was rejected if available, and “download Sample Excel for the correct template.”
2. **Zod → readable summary:** In `errorHandler`, keep `details: flatten()` but set `error` to a short human summary (first 2–3 field paths + messages), not only `"Validation failed"`.
3. **Multer size/limits:** Map common `MulterError` codes to clear copy (file too large, unexpected field) instead of raw multer text when unclear.
4. **Prisma:** Extend [`api/src/lib/prisma-errors.ts`](api/src/lib/prisma-errors.ts) only where duplicates still say `"Duplicate value not allowed"` — name the entity when `meta.target` is known; leave unknown as a clear generic conflict message.

## Phase 2 — Spreadsheet imports (primary UX win)

Unify issue **content** (and Excel **sheet row** numbering). Keep existing soft vs hard semantics except assessment (below).

| Import | API | Soft/hard today | Change |
|--------|-----|-----------------|--------|
| Quiz questions | [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts) | Soft 200 + `issues[]`; good rows still created | Richer strings; use **sheet row** (not array index); Zod issue → column + fix hint |
| Reflection questions | [`api/src/modules/reflections/routes.ts`](api/src/modules/reflections/routes.ts) | Soft | Same |
| Chairman mappings | [`api/src/lib/chairman.ts`](api/src/lib/chairman.ts) + routes | Soft | Same |
| College emails | [`api/src/lib/college-email-import.ts`](api/src/lib/college-email-import.ts) | Soft | Same; include conflicting email when safe |
| Activity scores / reflection points | [`api/src/lib/activity-scores.ts`](api/src/lib/activity-scores.ts), [`api/src/lib/reflection-points-import.ts`](api/src/lib/reflection-points-import.ts) | Structured `{row, message}` | Enrich `message` only; keep object shape |
| **Assessment statements** | [`api/src/modules/assessments/routes.ts`](api/src/modules/assessments/routes.ts) | Fail-fast throw | **Collect all**; if any issue → `AppError(400, summary, 'IMPORT_VALIDATION_FAILED', { issues })` and **no** `createMany`; if clean → import as today |

Header/file-level failures (missing columns, empty sheet, no data rows) get explicit expected headers + “use Sample Excel”.

**Admin UI**

- [`admin/src/pages/admin/assessment-detail.tsx`](admin/src/pages/admin/assessment-detail.tsx): Match quiz import result dialog (summary + scrollable issues). On catch, read `issues` from `ApiError.data` when present.
- Align issue list rendering on quiz / reflection / chairman / students / activity pages so long professional lines wrap and remain readable (no logic change beyond display of richer strings / assessment dialog).
- Hard failures without `issues` still toast/`Dialog` summary from `err.message` (now more detailed).

## Phase 3 — Remaining admin + student AppError / UI copy

**API:** Pass through `api/src` `AppError` / student auth messages and rewrite only **vague or unhelpful** ones (e.g. bare `'Not found'`, `'Forbidden'`, `'Upload failed'`, short import stubs). Leave already-clear messages (schedule window rules, attendance codes, etc.) unless a small clarity tweak helps. Prefer: what resource, why blocked, what the user should do next.

**Admin client:** Prefer `ApiError.message`; replace weak fallbacks (`'Import failed'`, `'Save failed'`, `'Request failed'`) with action-specific fallbacks only when `message` is missing.

**Student client:** Same pattern across list/take/register/profile/group/etc. Keep attendance’s code-based titles; ensure body text from API is the detailed explanation. Improve [`student/src/components/page-state.tsx`](student/src/components/page-state.tsx) default only if still generic. Do **not** invent new business rules in the browser.

**Auth / session:** Session-expired and registration conflicts already partly good; ensure duplicate email/phone and validation paths always surface the API sentence.

## Behavior preservation checklist

- Quiz/reflection/chairman/email: still soft-import good rows; only message richness + row numbering accuracy change.
- Assessment: still **all-or-nothing** writes; only diagnosis becomes complete + UI dialog.
- Activity/points validate→commit flows unchanged except clearer `message` strings.
- Success toasts, sockets, scoring, authz, program scope: untouched.
- No shared cross-app package; no env/schema/migration changes.
- Deploy note in [`deploy/CHANGES.md`](deploy/CHANGES.md) (api + admin + student rebuild/restart) after implementation.

## Validation

Large cross-app pass → run `npm run check` (or `verify` if time allows) and fix real failures. Spot-check: wrong file type → 400 with clear text; bad assessment sheet → dialog with multiple sheet-row issues and **0** imported; quiz bad option row → issue names sheet row + column + fix; student start-ended quiz still shows existing coded message with clear prose.