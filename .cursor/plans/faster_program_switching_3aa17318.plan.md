---
name: Faster program switching
overview: "Speed up super-admin program changes in two evidence-driven phases: first remove duplicated client work and make cache transitions safe, then profile the result and optimize only the API hot paths that still dominate. Existing role scoping, program isolation, page behavior, and mutation rules remain unchanged."
todos:
  - id: client-switch-dedup
    content: Implement one-pass filter/scope transitions, no-op guards, and safe loading-state behavior
    status: completed
  - id: query-cache-isolation
    content: Deduplicate program-window fetching and correct scope-sensitive query keys
    status: completed
  - id: measure-switching
    content: Measure dashboard and heavy-page switching and verify role/socket/data isolation
    status: completed
  - id: conditional-api-optimization
    content: Optimize only server hot paths confirmed by measurements
    status: completed
  - id: verify-rollout
    content: Run full verification, regression checks, and update deployment instructions
    status: completed
isProject: false
---

# Faster Super-Admin Program Switching

## Phase 1: remove duplicated client work
- In [`admin/src/lib/program-filter.tsx`](admin/src/lib/program-filter.tsx) and [`admin/src/lib/program-scope.tsx`](admin/src/lib/program-scope.tsx), make a filter change update the filter and primary singular scope first, then perform exactly one active-query invalidation. Keep direct scope changes invalidating normally.
- Add equality/no-op guards so reapplying the current filter or scope—including the initial stored selection—does not trigger another full refetch. Preserve the current synchronous snapshots/local storage updates so every API request continues receiving the new program IDs.
- Align [`admin/src/components/scope-transition-overlay.tsx`](admin/src/components/scope-transition-overlay.tsx) with the complete filter transition, while retaining the current blocking behavior that prevents users interacting with old-program data during a switch.
- Consolidate duplicate program-window fetching between [`admin/src/lib/program-scope.tsx`](admin/src/lib/program-scope.tsx) and [`admin/src/lib/program-window.ts`](admin/src/lib/program-window.ts), using a filter-aware cache key for multi-program super-admin selections. Ensure the sidebar, dashboard, and reports still show the correct union date window.
- Audit active page query keys touched by switching and add the scope/filter identity only where it is missing and stale cross-program data could otherwise be reused. Do not broadly add `keepPreviousData`, because old-program rows must never remain visible after a switch.

## Measure before deeper changes
- Reuse already-running API/admin dev servers if available; otherwise use short-lived verification only and clean it up afterward.
- In the browser, measure request count and visible transition duration before/after representative switches on the dashboard and one data-heavy page. Confirm there is one refetch wave, no duplicate program-window request, no old-program flash, and correct Socket.IO room resubscription.
- Test both a single-course filter and a multi-college filter, then confirm a locked course admin still cannot switch or widen scope.

## Phase 2: optimize only measured server bottlenecks
- If network/runtime evidence still shows API work dominating, batch program-setting/window reads in [`api/src/lib/settings.ts`](api/src/lib/settings.ts) and their callers instead of issuing one settings query per course.
- If dashboard trend/heatmap endpoints dominate, replace serial per-date reads with bounded/batched work in [`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts) and [`api/src/lib/daywise-performance-trend.ts`](api/src/lib/daywise-performance-trend.ts), preserving score results and transaction safety.
- Reuse request-resolved actor/program scope in [`api/src/lib/program-scope.ts`](api/src/lib/program-scope.ts) where the same request currently repeats lookups; never cache authorization across requests or skip super-admin filter validation.
- Add a Prisma index/migration only if query evidence identifies a concrete database scan; existing migrations remain immutable. Avoid speculative schema changes.

## Regression and rollout
- Run `npm run verify` because this can span shared admin query behavior and conditional API hot paths; fix introduced typecheck, lint, format, build, or test failures.
- Manually verify dashboard, students, reports, settings, attendance/live socket refresh, logout/login cache clearing, super-admin multi-program selection, and locked-admin scope behavior.
- Append deployment steps to [`deploy/CHANGES.md`](deploy/CHANGES.md): admin rebuild for Phase 1, plus API restart/migration instructions only if Phase 2 changes require them.