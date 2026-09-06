---
name: Header Edit Scope
overview: Add a persistent header control that shows and switches the Super Admin singular edit program (college · course) among the sidebar filter selection, so create/edit pages always make the active target obvious.
todos:
  - id: header-component
    content: Add HeaderEditScope component (Select/chip) wired to filter offerings + applyScope
    status: completed
  - id: layout-mount
    content: Mount in admin layout header; hide on scope-exempt routes; role-aware locked/interactive states
    status: completed
  - id: filter-helpers
    content: Export selectedOfferings / clamp scope-to-filter helper from program-filter
    status: completed
  - id: target-fields
    content: Constrain ProgramTargetFields options to current filter offerings
    status: completed
  - id: validate
    content: Run npm run check and sanity-check multi vs single vs locked-admin UX
    status: completed
isProject: false
---

# Header college–course edit selector

## Problem

Super Admin can select **multiple colleges** under one course type in the sidebar [`ProgramFilterBar`](admin/src/lib/program-filter.tsx). Lists/stats use that multi filter (`collegeIds`/`courseIds`), but **mutations and most CRUD pages** use the singular **edit scope** (`collegeId`/`courseId` via [`useProgramScope`](admin/src/lib/program-scope.tsx)).

Today the edit target is only hinted as a small `Editing: {college}` line inside the collapsed sidebar panel (`primaryLabel`), and only when more than one college is selected. The top header ([`layout.tsx`](admin/src/pages/admin/layout.tsx) `<header>`) never shows it — so on Students, Attendance, Quizzes, Reflections, Settings, etc. it is unclear which college–course edits hit.

```mermaid
flowchart LR
  SidebarFilter["Sidebar multi filter"] -->|"collegeIds + courseIds"| Lists["Dashboard / reports / leaderboards"]
  SidebarFilter -->|"primaryOffering → applyScope"| EditScope["Singular edit scope"]
  EditScope --> Mutations["Settings / quizzes / attendance / API writes"]
  HeaderPicker["New header selector"] -->|"applyScope only"| EditScope
```

## Chosen approach

Keep the existing split:

- **Sidebar filter** = which programs are in view for multi-college reads.
- **Header selector** = which **one** offering inside that filter is the active **edit context** (`applyScope`). Changing it does **not** shrink the multi filter.

This matches how the API already works (`isMultiFilterPath` vs singular scope in [`api.ts`](admin/src/lib/api.ts)).

## UI / placement

In [`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx), inside the existing header (after breadcrumb, before Live QR / theme):

- Add a compact control: label **Editing** + shadcn `Select` (or `DropdownMenu`) showing `College · Course`.
- Responsive: truncate on narrow widths; keep usable on mobile (`min-w-0`, max width capped).
- Show on **program-scoped routes** (same idea as `ProgramScopeGate` — hide on `scopeExemptPath`: colleges, admins, chairmen, profile).
- Roles:
  - **Super Admin**: interactive when the current filter has **2+** offerings; when exactly one, show the same chip as read-only (still visible).
  - **Course-scoped Admin**: read-only locked label (`scopeLabel` + lock icon) — no picker.
  - **Chairman**: omit (not an edit-scope actor for these pages).

Visual direction: reuse brand-green accent already used in the filter bar so the header chip reads as “active program,” not a second unrelated control.

## State wiring

1. New component e.g. [`admin/src/components/header-edit-scope.tsx`](admin/src/components/header-edit-scope.tsx) (keeps layout thin).
2. Derive selectable offerings from the **committed** program filter + `buildCourseGroups` (same helpers as the filter bar). Export a small helper from [`program-filter.tsx`](admin/src/lib/program-filter.tsx) if needed (e.g. `selectedOfferings(filter, colleges)`), and optionally expose `setPrimaryScope` / reuse `applyScope` directly.
3. On change: call `applyScope({ collegeId, courseId })` only — do **not** rewrite `collegeIds`/`courseIds` in the filter.
4. Guardrails:
   - If current `scope` is outside the filter selection (edge case after filter shrink), clamp to the first selected offering (same rule as today’s `primaryOffering`).
   - While `filterTransitioning` / `scopeTransitioning`, disable the control.
5. Keep sidebar `primaryLabel` as a secondary reminder, or shorten it to avoid duplication once the header is authoritative (prefer: keep a short “Editing …” in the sidebar summary when multi-selected).

## Page coverage (no per-page forks required)

Because scope is global, one header control covers:

- Settings, Attendance (+ QR flows), Quizzes, Reflections, Activities, Assessments, Groups, Specializations, Mentors, Re-attempt, Students (API-scoped writes), etc.

Dashboard / Reports / Leaderboards still use the multi filter for data; the header still shows **which program creates/edits use**, which remains useful when Super Admin jumps from a multi-college report into a CRUD page.

## Create-form alignment

[`ProgramTargetFields`](admin/src/components/program-target-fields.tsx) on create dialogs (quizzes / attendance / reflections / activities) currently lists **all** colleges. Tighten options to **offerings in the current filter** so create targets cannot diverge from the header/filter context. Header remains the always-visible source of truth; form fields stay for explicit confirmation on create.

## Out of scope

- No API / Prisma / env changes.
- No change to multi-filter semantics for stats/reports.
- No shared packages across apps.

## Validation

- `npm run check` from repo root after the admin UI changes.
- Manual: Super Admin with 2+ colleges selected → header shows editable picker → switch college → Settings / Quizzes list refetch for new scope; sidebar multi selection unchanged. Single-college filter → read-only chip. Course-scoped admin → locked label.
