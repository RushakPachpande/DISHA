---
name: Code quality validation
overview: Add deterministic per-app typecheck scripts and a root `npm run check`, then an always-apply Cursor rule so Agent validates after logical edit batches instead of trusting the Problems panel. ESLint is deliberately out of scope for this pass because none exists yet.
todos:
  - id: add-typecheck-scripts
    content: Add typecheck scripts to api, admin, and student package.json
    status: completed
  - id: add-root-check
    content: Add root typecheck, format:check, and check scripts (npm --prefix)
    status: completed
  - id: create-validation-rule
    content: Create alwaysApply .cursor/rules/code-quality-validation.mdc with exact commands + workflow
    status: completed
  - id: patch-no-regressions
    content: Update no-regressions-clean-edits.mdc to require CLI validation, not Problems panel
    status: completed
  - id: smoke-run-check
    content: Smoke-run npm run check; fix script wiring only if needed
    status: pending
isProject: false
---

# Code-quality validation + Cursor rule

## Audit results (A–E)

### A. Commands that currently validate each app

| App | Typecheck | Lint | Format | Build | Tests |
|-----|-----------|------|--------|-------|-------|
| [api/](api/) | *(none — only emit via build)* | **none (no ESLint)** | `npm run format:check` | `npm run build` (`tsc`) | `npm run test` |
| [admin/](admin/) | *(embedded in build)* | **none** | `npm run format:check` | `npm run build` (`tsc -b && vite build`) | none |
| [student/](student/) | *(embedded in build)* | **none** | `npm run format:check` | `npm run build` (`tsc -b && vite build`) | none |

Root [package.json](package.json): DB helpers only — **no** `check` / `typecheck` / `lint`.

### B. Canonical full-repo validation (to add)

Independent apps (no workspaces). Use `npm run … --prefix <app>` from root:

```text
npm run check
  ├── api typecheck + format:check
  ├── admin typecheck + format:check
  └── student typecheck + format:check
```

Per-app scripts to add:

- **api:** `"typecheck": "tsc --noEmit"`
- **admin / student:** `"typecheck": "tsc -b --pretty false"` (same TS project graph as build, without Vite)

Root scripts:

- `"typecheck": "npm run typecheck --prefix api && npm run typecheck --prefix admin && npm run typecheck --prefix student"`
- `"format:check": "npm run format:check --prefix api && …"` (same pattern)
- `"check": "npm run typecheck && npm run format:check"`

### C. Gaps vs what Cursor can report

1. **Problems panel is open-file biased** — not a whole-repo report.
2. **No ESLint** anywhere — editor red marks are almost always TypeScript (unused locals on frontends, path/module resolution, etc.), not lint.
3. **API vs frontend TS strictness differs** — admin/student have `noUnusedLocals` / `noUnusedParameters`; api does not ([api/tsconfig.json](api/tsconfig.json) vs [admin/tsconfig.app.json](admin/tsconfig.app.json)).
4. **`npm run build` alone is slow/heavy** for Agent loops; frontends also need Vite success, which `typecheck` does not cover.
5. **TS versions differ** — api `typescript@^5.9`, admin/student `~6.0` — workspace TS version can diverge from app TS if not “Use Workspace Version”.
6. **Existing rules are soft** — [no-regressions-clean-edits.mdc](.cursor/rules/no-regressions-clean-edits.mdc) says “no red marks” but does **not** require running CLI validation; [codequality.mdc](.cursor/rules/codequality.mdc) is agent-behavior boilerplate, not validation.

### D. Agent validation workflow (chosen default)

Validate **after a logical series of edits**, not after every keystroke.

1. Identify affected app(s) from paths (`api/`, `admin/`, `student/`).
2. Run that app’s `npm run typecheck` (from the app dir or `--prefix`).
3. If changes touch formatting-sensitive files or multiple apps / uncertain scope → run root `npm run check`.
4. Also run `npm run build` in an affected frontend when the change can break Vite (env types, `vite.config`, assets, `package.json` deps) or when typecheck alone is insufficient.
5. For api test-touched areas, run `npm run test` in `api/` when practical.
6. On failure: fix root cause → re-run → do not suppress with `@ts-ignore` / `eslint-disable` without justification.
7. Do **not** treat an empty Problems panel as proof the repo is clean.

**Out of this pass:** adding ESLint, husky/pre-commit, or CI `check` jobs (document as follow-ups). Prettier `format:check` stands in for the “lint” layer until ESLint is intentionally introduced.

### E. Cursor rule (create-rule skill)

Create **always-apply** rule: [`.cursor/rules/code-quality-validation.mdc`](.cursor/rules/code-quality-validation.mdc)

- `alwaysApply: true` (repo-wide Agent behavior; not glob-gated).
- Mandate the workflow in D with **exact commands** for this repo.
- Explicitly: Problems panel is non-authoritative.
- Require a short validation report in the final Agent reply (typecheck / format / build / tests — or why skipped).
- Keep under ~50 lines; one concern; concrete ❌/✅ examples.
- Cross-link lightly: update [no-regressions-clean-edits.mdc](.cursor/rules/no-regressions-clean-edits.mdc) checklist to say “run `typecheck` / root `npm run check`” instead of implying IDE Problems alone.

Do **not** expand [codequality.mdc](.cursor/rules/codequality.mdc) — leave that file alone; new rule owns validation.

## Implementation steps (after you approve)

1. Add `typecheck` to [api/package.json](api/package.json), [admin/package.json](admin/package.json), [student/package.json](student/package.json).
2. Add root `typecheck`, `format:check`, and `check` scripts to [package.json](package.json).
3. Create `.cursor/rules/code-quality-validation.mdc` (alwaysApply).
4. Patch `no-regressions-clean-edits.mdc` checklist to require CLI validation.
5. Smoke-run `npm run check` once from root to confirm scripts work (fix any script wiring only — **no broad code cleanup** in this pass).
6. No `deploy/CHANGES.md` entry (docs/scripts/rules only; no VPS runtime impact).

## Why this fixes the real problem

```mermaid
flowchart TD
  agent[Cursor_Agent_edits]
  agent --> batch[Logical_edit_batch_done]
  batch --> scope{Affected_apps}
  scope -->|one_app| tc[app_npm_run_typecheck]
  scope -->|multi_or_unsure| root[root_npm_run_check]
  tc --> fail{Fails?}
  root --> fail
  fail -->|yes| fix[Fix_root_cause]
  fix --> tc
  fail -->|no| done[Task_complete_report_results]
```

Deterministic CLI checks catch whole-project TS/format issues that open-file LSP diagnostics miss. The rule makes Agent run those checks before declaring done.
