---
name: Persist table selection
overview: Selected rows/cards are cleared because `useTableSelection` resets `selectedIds` whenever search or filters change. Keep those IDs across search, filter, and pagination; only drop the “all matching / this page” scope so the header checkbox stays accurate.
todos:
  - id: fix-hook
    content: Stop clearing selectedIds on filterKey change in use-table-selection.ts; still reset selectScope
    status: completed
  - id: deploy-log
    content: Append admin rebuild steps to deploy/CHANGES.md
    status: completed
isProject: false
---

# Persist row selection across search and filters

## What’s going wrong

All admin multi-select lists use [`admin/src/hooks/use-table-selection.ts`](admin/src/hooks/use-table-selection.ts). IDs are stored in a `Set`, which is correct for keeping off-screen rows selected. A `useEffect` then **deletes that entire Set** when `filterKey` changes:

```24:27:admin/src/hooks/use-table-selection.ts
  useEffect(() => {
    setSelectedIds(new Set());
    setSelectScope('none');
  }, [filterKey]);
```

Pages pass search (and often filters) into `filterKey`, so typing a new search after selecting a student wipes the prior selection. That matches what you see on Students, Chairman students, quizzes, quiz questions, and activities.

```mermaid
flowchart LR
  selectRow[Select student A]
  search[Search for student B]
  filterKey["filterKey changes"]
  wipe["selectedIds = empty Set"]
  selectRow --> search --> filterKey --> wipe
```

Pagination already keeps IDs (`pageKey` only resets `selectScope` from `'page'` to `'none'`). Search/filter should behave the same way.

## Fix (one hook change)

In [`admin/src/hooks/use-table-selection.ts`](admin/src/hooks/use-table-selection.ts), **stop clearing `selectedIds` on `filterKey` change**. Still reset `selectScope` to `'none'`:

- **Keep IDs** so previously selected students/quizzes/etc. stay selected after search, group filter, status filter, or any other list activity.
- **Reset scope** so “All matching selected” / a fully-checked header does not carry over to a *different* result set. After a search, the bar still shows `N selected`; the header is indeterminate if anything is selected.

Callers do not need to change. They already pass `filterKey` (e.g. students: `` `${searchQ}|${groupFilter}` ``). That key remains useful for dropping stale `'all'` / `'page'` scope.

Explicit **Clear**, unchecking a row, and completing a bulk action still call `clear()` / `toggleOne` as today.

## What stays the same

- Header “select this page” / “select all matching” still **replaces** the Set with the current page or current filtered IDs (intentional selection action, not a side effect of search).
- Lists with a static `filterKey` (colleges, specializations, attendance, chairman mappings) are unchanged except they inherit the safer hook.

## Deploy

Admin frontend only. Append an entry to [`deploy/CHANGES.md`](deploy/CHANGES.md) for pull + admin rebuild + re-serve.
