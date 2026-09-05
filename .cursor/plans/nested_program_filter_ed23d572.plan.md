---
name: Nested Program Filter
overview: Replace the sidebar ProgramFilterBar’s two College/Course popovers with a nested checkbox tree (colleges → courses), cascading selection on college toggle, and per-college course IDs instead of cross-college name sync.
todos:
  - id: replace-toggle-course
    content: Replace toggleCourseName / expandByCourseName with per-college toggleCourse(courseId, collegeId)
    status: completed
  - id: nested-filter-ui
    content: Rebuild ProgramFilterBar as nested college → courses checkbox tree with expand, cascade, indeterminate
    status: completed
  - id: cleanup-popover
    content: Remove MultiSelectPopover and unused Popover/ChevronsUpDown imports; keep Apply/Reset
    status: completed
isProject: false
---

# Nested Program Filter Bar

## Goal

Restyle and rewire [`ProgramFilterBar`](admin/src/lib/program-filter.tsx) to match the attached nested pattern:

- Title: **Program filter**
- Top level: each **college** with checkbox + expand chevron
- When expanded: nested **Courses** group with a vertical guide line and per-college course checkboxes
- Checking a college selects **all** its active courses and expands; unchecking clears those courses (existing `toggleCollege` cascade)
- Course toggles are **per course ID** within that college (drop cross-college name sync)

Scope stays UI + filter draft logic in admin only. API filter shape `{ collegeIds, courseIds }` is unchanged.

## Decisions (locked)

| Decision | Choice |
|---|---|
| Parent checkbox | Cascade: check college → all its courses; uncheck → remove them |
| Course model | Per-college `courseId` (not shared name across colleges) |
| Apply / Reset | Keep current apply-on-pending + Reset-to-all behavior |
| Placement | Sidebar `ProgramFilterBar` only (layout already passes compact classes) |

## UI structure

```text
Program filter
  [badge summary if applied]
  ☐ College A
  ☑ College B  ∨
  │  Courses
  │  ☐ Course 1
  │  ☐ Course 2
  ☐ College C
  [Apply if pending] [Reset]
```

Visual cues (match image intent, use existing tokens):

- Bold section titles (`Program filter`, nested `Courses`)
- Checkbox labels use primary/link-adjacent color (`text-primary` or brand token already used in admin)
- Nested block indented with `border-l` vertical guide
- Chevron expands/collapses courses under a college (auto-expand when college is checked; allow manual collapse)

Use existing shadcn [`Checkbox`](admin/src/components/ui/checkbox.tsx) + `Button`; remove `MultiSelectPopover` / `Popover` usage from this bar.

## Logic changes in [`program-filter.tsx`](admin/src/lib/program-filter.tsx)

1. **Replace `toggleCourseName` with `toggleCourse(courseId, collegeId)`**
   - Add course → ensure college is in `draftCollegeIds`
   - Remove course → drop that `courseId`; if college has no remaining selected courses, remove college from `draftCollegeIds`
2. **Remove** `expandByCourseName`, `normalizeCourseName` usage for selection, and the course-name aggregation in the bar
3. **Indeterminate college checkbox** when some (not all) of that college’s courses are selected (`checked="indeterminate"` if supported by the shadcn Checkbox)
4. **Local expand state** in `ProgramFilterBar`: `Set`/`Record` of expanded college IDs; sync expand-on when `toggleCollege` selects a college
5. **Summaries**: keep compact badge (`N Colleges · M Courses`) from `filterLabel`; drop separate College/Course popover summaries
6. **Export/context API**: update `ProgramFilterState` to expose `toggleCourse` instead of `toggleCourseName` (only used inside this file today)

Leave [`findValidFilter`](admin/src/lib/program-filter.tsx), storage key, `bindProgramFilter`, and API headers as-is.

## Out of scope

- [`ProgramScopeSelector`](admin/src/lib/program-scope.tsx) (single college/course selects for non-multi pages)
- API / backend filter semantics
- Deploy notes (admin UI-only; no env/migration)

## Files

- Primary: [`admin/src/lib/program-filter.tsx`](admin/src/lib/program-filter.tsx)
- Consumer unchanged: [`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx) (already mounts `ProgramFilterBar`)
