---
name: Course admin crash hotfix
overview: "Fix the course-admin login crash (React max update depth / #185) caused by ProgramFilterProvider unconditionally resetting a new filter object every render, then ship an admin SWA rebuild. Also clamp the heatmap date range once the program window loads so the companion 400 on group-performance stops."
todos:
  - id: fix-locked-filter-loop
    content: Guard locked-admin setFilter with sameFilter (+ draft sync) in ProgramFilterProvider
    status: completed
  - id: harden-expand-effect
    content: Stabilize ProgramFilterBar expand useEffect deps (no filter object identity)
    status: completed
  - id: clamp-heatmap-range
    content: Clamp group-performance heatmap range when program window loads
    status: completed
  - id: deploy-changes
    content: Add newest-first deploy/CHANGES.md entry for admin SWA redeploy
    status: completed
isProject: false
---

# Course-admin ProgramFilter crash hotfix

## Root cause

Production React error **#185** is the minified form of **Maximum update depth exceeded**. Dev stack points at [`admin/src/lib/program-filter.tsx`](admin/src/lib/program-filter.tsx) (`ProgramFilterBar` ~line 360), but the **driver** is the provider effect for locked course admins:

```135:146:admin/src/lib/program-filter.tsx
  useEffect(() => {
    if (locked && user?.collegeId && user.courseId) {
      const forced: ProgramFilter = {
        collegeIds: [user.collegeId],
        courseIds: [user.courseId],
      };
      setFilter(forced);           // always a new object
      setFilterSnapshot(forced);
      writeStoredFilter(forced);
      syncDraftFromFilter(forced);
      return;
    }
```

- `filter` is in that effect’s dependency array.
- React `useState` uses `Object.is`, so a **new** `{ collegeIds, courseIds }` always schedules an update even when IDs are unchanged.
- Effect runs again → infinite loop → layout dies on course-admin login.

[`ProgramScopeProvider`](admin/src/lib/program-scope.tsx) already avoids this by memoizing `lockedScope` (stable reference). The unlocked filter branch already uses `sameFilter` before `setFilter`; the locked branch does not.

```mermaid
flowchart TD
  login[Course admin login] --> lockedEffect[Locked filter effect]
  lockedEffect --> setFilter["setFilter(new object)"]
  setFilter --> reRender[Re-render]
  reRender --> lockedEffect
```

## Fix (admin only — no API change)

### 1. Guard locked filter updates — [`admin/src/lib/program-filter.tsx`](admin/src/lib/program-filter.tsx)

In the locked branch of `ProgramFilterProvider`:

- Build `forced` as today.
- Call `setFilter` / `setFilterSnapshot` / `writeStoredFilter` **only when** `!sameFilter(forced, filter)`.
- Call `syncDraftFromFilter(forced)` only when the filter changed **or** draft is still uninitialized (`draftCourseName == null`), matching the unlocked branch.

This stops the loop without changing course-admin UX (filter stays locked to assigned college/course).

### 2. Harden expand auto-open — same file, `ProgramFilterBar`

Keep the expand `useEffect`, but depend on a **stable string key** (`draftCourseName` / course name) rather than the `filter` object identity, so expand sync cannot amplify provider updates. Retain the existing functional update that returns `prev` when already expanded.

### 3. Companion 400 on heatmap (same deploy)

Request URL shows a 7-day range (`2026-09-01`–`2026-09-07`) while the client still has a multi-program stored filter in the query string. For course admins the API **overrides** to locked scope; the 400 is almost certainly from [`parseHeatmapRange`](api/src/lib/group-daily-performance.ts) / program-window bounds (e.g. induction start after `from`), not from multi-IDs.

In [`admin/src/components/group-performance-heatmap.tsx`](admin/src/components/group-performance-heatmap.tsx):

- After `windowQ` succeeds, if current `range` is outside `clampRange(..., windowQ.data)`, set range to `calendarLast7Range(windowQ.data)`.
- Guarding with a comparison avoids extra renders.

Do **not** change API validation in this hotfix.

### 4. Deploy notes

- Add a newest-first entry to [`deploy/CHANGES.md`](deploy/CHANGES.md): rebuild/redeploy **admin** SWA only (workflow [`.github/workflows/azure-swa-admin-disha.yml`](.github/workflows/azure-swa-admin-disha.yml)).
- No API restart, migrations, or env changes.

## Verification

1. Log in as **course admin** (`role === 'admin'` with `courseId`) — layout must render; no max-update-depth / #185.
2. Program filter shows locked assigned program; sidebar usable.
3. Dashboard heatmap: no persistent 400 once program window is loaded (or a clear “need two days” empty state if the window is single-day).
4. Spot-check **super admin**: multi-college filter apply/reset still works (unlocked path unchanged aside from expand deps).

## Out of scope

- API / Prisma / student app
- Broader program-filter refactors
- Error-boundary addition (nice-to-have later; not required to stop the crash)
