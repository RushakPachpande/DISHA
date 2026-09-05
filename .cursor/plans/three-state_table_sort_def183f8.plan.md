---
name: Three-State Table Sort
overview: Change admin `useTableSort` so clicking a sortable header cycles ascending → descending → reset to the hook’s default, covering every SortableHead / TableSortSelect consumer without per-page logic.
todos:
  - id: sort-hook-cycle
    content: Update useTableSort onSort to asc → desc → reset to initial
    status: completed
  - id: sort-head-aria
    content: Add SortableHead aria-labels for next sort action
    status: completed
  - id: sort-deploy-note
    content: Append deploy/CHANGES.md for admin rebuild
    status: completed
isProject: false
---

# Three-State Table Header Sort

## Context

Sortable table headers are **admin-only**. Shared pieces:

- [`admin/src/hooks/use-table-sort.ts`](admin/src/hooks/use-table-sort.ts) — `onSort` currently toggles only `asc` ↔ `desc` on the same column
- [`admin/src/components/sortable-head.tsx`](admin/src/components/sortable-head.tsx) — calls `onSort(column)`
- [`admin/src/components/table-sort-select.tsx`](admin/src/components/table-sort-select.tsx) — mobile select already has an explicit “Clear sort · Default” path

Student app has no `SortableHead` / `useTableSort`. No student change.

## Behavior

Update `onSort` in `useTableSort` to a 3-step cycle per column:

1. Inactive column click → select that column, `asc`
2. Same column while `asc` → `desc`
3. Same column while `desc` → **reset to default**: `sortBy = initial`, `sortDir = 'asc'`

`initial` is the existing hook argument (`useTableSort('name')`, `useTableSort()`, etc.):

- Pages with `initial === ''` clear sort (neutral `ArrowUpDown` on all headers)
- Pages with a default column (e.g. `'name'`, `'window'`, `'date'`) restore that column ascending — same idea as several `onClear={() => setSort('name')}` handlers

```ts
const onSort = useCallback(
  (column: K) => {
    if (sortBy !== column) {
      setSortBy(column);
      setSortDir('asc');
      return;
    }
    if (sortDir === 'asc') {
      setSortDir('desc');
      return;
    }
    setSortBy(initial);
    setSortDir('asc');
  },
  [sortBy, sortDir, initial],
);
```

No page-by-page edits required; all `SortableHead` consumers inherit the cycle.

## UI polish

In [`sortable-head.tsx`](admin/src/components/sortable-head.tsx), set a short `aria-label` on the header button reflecting the next action (e.g. “Sort {label} ascending” / “… descending” / “Clear {label} sort”) so the third click is discoverable to assistive tech. Icons stay as today (`ArrowUp` / `ArrowDown` / `ArrowUpDown`).

`TableSortSelect` stays as-is (already supports default clear).

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): rebuild + re-serve **admin** only.

## Out of scope

- Student app (no sortable headers)
- Changing `sortRecords` or per-page `sortBy || fallback` accessors
- New mobile-select options
