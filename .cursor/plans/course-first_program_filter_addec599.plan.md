---
name: Course-first program filter
overview: Invert the sidebar program picker to Course → Colleges (grouped by course name), allow multi-selecting colleges under one course type, and send the matching per-college course UUIDs so view-only pages compare within the same program across colleges.
todos:
  - id: course-groups-helpers
    content: Add course-name grouping helpers; rewrite filter storage/validation/default for multi-college under one name
    status: completed
  - id: nested-ui-apply
    content: Rebuild ProgramFilterBar as Course → Colleges with multi-check + Apply; sync primary scope
    status: completed
  - id: api-singular-attach
    content: Attach singular collegeId/courseId only when filter has exactly one college
    status: completed
  - id: query-key-deploy
    content: Fix programFilterQueryKey for multi ids; append deploy/CHANGES.md
    status: completed
isProject: false
---

# Course-first program filter (Course → Colleges)

## Goal

Replace College → Courses nesting with:

```text
PGDM
  - IBMR
  - IIBR
  - ASM
MCA
  - IBMR
MBA REGULAR
  - IBMR
  - IPS
```

- **One course type** selected at a time (grouped by **course name**, case-insensitive; matches seed catalog names like `PGDM`, `MBA REGULAR`).
- **Colleges under that type are multi-selectable**.
- View-only APIs receive **all selected colleges’ course UUIDs** for that name → same-program comparison across colleges (not across PGDM vs MCA).

## Data shape (unchanged wire format)

Keep [`ProgramFilter`](admin/src/lib/program-filter.tsx) as:

```ts
{ collegeIds: string[]; courseIds: string[] }
```

Semantics after this change:

| Field | Meaning |
|-------|---------|
| `courseIds` | Course row UUIDs for the selected **name** at each checked college (1:1 with selected colleges) |
| `collegeIds` | Selected college UUIDs |

API already accepts multi `collegeIds`/`courseIds` on reports/leaderboards/groups ([`admin/src/lib/api.ts`](admin/src/lib/api.ts) `isMultiFilterPath` + [`resolveAdminProgramFilter`](api/src/lib/program-scope.ts)). Prior multi-filter math (per-row `quizCount`, union window, etc.) stays valid: each student still belongs to one college’s course row.

## UI / state ([`admin/src/lib/program-filter.tsx`](admin/src/lib/program-filter.tsx))

Rebuild nesting helpers:

- `buildCourseGroups(colleges)` → `{ name, offerings: { collegeId, collegeName, courseId }[] }[]` sorted by name.
- Draft: `draftCourseName` + `draftCollegeIds` (colleges under that name only).
- Applied filter: resolve offerings → `{ collegeIds, courseIds }` for checked colleges.

**Selection rules**

1. Expanding/choosing a different course name switches the active type and clears colleges from other types.
2. Checkboxes on colleges under the active course (multi).
3. **Apply** commits draft → storage + snapshot + invalidate queries (restore Apply; multi-select needs an explicit commit).
4. **Default / Reset**: first course group by name, **all** its colleges selected.
5. Label: `PGDM · 3 colleges` (or up to two college names when few).

**Locked admins**: unchanged read-only chip for their assigned college · course.

**Primary scope for mutations**: on Apply, call `applyScope` with the **first selected offering** (college name sort) so Quizzes/Students/etc. still have a single `collegeId`+`courseId`. Show that primary in the selection chip subtitle when multiple colleges are selected (e.g. `Editing: IBMR`).

```mermaid
flowchart LR
  ui["Course name + multi colleges"]
  filter["filter collegeIds + courseIds"]
  scope["scope = first offering"]
  views["Dashboard / Reports / Leaderboards"]
  mut["Quizzes / Students / Settings"]
  ui --> filter
  filter --> views
  filter --> scope
  scope --> mut
```

## Storage / query keys

- Persist full multi arrays again in `PROGRAM_FILTER_STORAGE_KEY` (migrate: if old single pair exists, keep it; if courseIds span multiple names, keep only the first name’s offerings).
- [`programFilterQueryKey`](admin/src/lib/program-filter.tsx): sort-join all `collegeIds` and `courseIds` (not only `[0]`).

## API client ([`admin/src/lib/api.ts`](admin/src/lib/api.ts))

Keep attaching `collegeIds`/`courseIds` on multi-filter paths. Attach singular `collegeId`/`courseId` only when **exactly one** college is selected (remove always-`[0]` that misleads multi selection for singular-only handlers). Mutation routes continue to use program **scope**.

## Call sites

- Dashboard / reports / leaderboards already key off `programFilterQueryKey(filter)` — no logic change beyond richer keys.
- No API schema changes; no migrations.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): admin rebuild only.
