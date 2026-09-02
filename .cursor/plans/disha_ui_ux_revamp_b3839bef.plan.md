---
name: DISHA UI UX revamp
overview: Fix program-scope overflow and students table scroll, add groups mentor display, surface per-course induction dates in admin, block interactions during scope changes, and roll out shared bento-grid layout, micro-animations, and visual polish across both admin and student apps.
todos:
  - id: scope-students-scroll
    content: Fix layout header, ProgramScopeSelector, students page overflow, and audit duplicate table scroll wrappers
    status: completed
  - id: groups-mentor
    content: Include mentor in GET /api/groups/all and show read-only mentor on groups cards/dialog
    status: completed
  - id: course-dates-ui
    content: Add induction dates to course create/edit API + colleges UI; show window in scope header and student home
    status: completed
  - id: scope-blocker
    content: Add scopeTransitioning state, ScopeTransitionOverlay, await invalidateQueries on Apply
    status: completed
  - id: bento-grid
    content: Create BentoGrid/BentoCell in admin and student; replace ad-hoc card grids
    status: completed
  - id: micro-animations
    content: Add CSS animation tokens to both index.css and apply to interactive components
    status: completed
  - id: visual-sweep
    content: Add StatRing, SectionHeader, PageShell, VisualEmpty; sweep all admin and student pages
    status: completed
isProject: false
---

# DISHA UI/UX Revamp Plan

## Scope summary

| # | Request | Approach |
|---|---------|----------|
| 1 | Program scope overflow + students horizontal scroll | Layout constraints + header restructure + table-only scroll |
| 2 | Groups mentor display | API include + read-only UI |
| 3 | Per-college/course induction dates | Backend already per-course; expose in Colleges + scope header |
| 4 | Scope-change loading blocker | Overlay during apply + query refetch |
| 5 | Bento grid responsiveness | Shared `BentoGrid` component in both apps |
| 6 | Micro-animations | CSS-only tokens (no new animation libs) |
| 7 | Visual factor project-wide | Shared visual primitives applied across all pages |

---

## Phase 1 — Program scope header + students scroll fix (critical)

### Root cause
- [`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx): header crams breadcrumb + `ProgramScopeSelector` + `LiveAttendanceQrChip` in one row; Apply button pushed off-screen on mid-width viewports.
- [`admin/src/pages/admin/students.tsx`](admin/src/pages/admin/students.tsx): filter toolbar has no `flex-wrap` / `min-w-0`; page content can exceed `SidebarInset` width.
- Double `overflow-x-auto`: students wrapper **and** [`admin/src/components/ui/table.tsx`](admin/src/components/ui/table.tsx) both scroll.

### Changes

**A. Layout shell** ([`layout.tsx`](admin/src/pages/admin/layout.tsx))
- Split header into two rows on `lg` breakpoint and below:
  - Row 1: `SidebarTrigger` + breadcrumb
  - Row 2: program scope (full width) + QR chip + mobile theme toggle
- On `xl+`: single row with `grid grid-cols-[1fr_auto]` so scope never competes with breadcrumb for space.
- Add `min-w-0` to `SidebarInset`, header, and `main`.
- Change `main` to `overflow-y-auto overflow-x-hidden` (vertical scroll only at page level).

**B. Program scope selector** ([`program-scope.tsx`](admin/src/lib/program-scope.tsx))
- Redesign `ProgramScopeSelector compact`:
  - Pill-style container with subtle `bg-muted/40` border
  - College + Course selects in a `grid grid-cols-2 gap-2` with `min-w-0`
  - Apply button always visible (`shrink-0`, icon+text on sm+, icon-only on xs)
  - Active scope chip: `ASM · PGDM` badge (truncate) instead of hidden-until-lg label
  - Optional: collapse to a `Popover` on `< md` if still tight (fallback only if two-row header insufficient)

**C. Students page scroll containment** ([`students.tsx`](admin/src/pages/admin/students.tsx))
- Page root: `flex min-w-0 max-w-full flex-col gap-4`
- Filter row: `flex flex-wrap items-center gap-2` (allow wrap on all breakpoints)
- Remove outer `overflow-x-auto` wrapper around `Table` (keep scroll inside `Table` component only)
- Wrap `ResponsiveRecordList` in `min-w-0 w-full` so table scroll is internal

**D. Shared table pattern** (audit other list pages)
- Apply same `min-w-0` + single scroll container pattern to pages using `ResponsiveRecordList` with duplicate wrappers: [`colleges.tsx`](admin/src/pages/admin/colleges.tsx), [`mentors.tsx`](admin/src/pages/admin/mentors.tsx), [`admins.tsx`](admin/src/pages/admin/admins.tsx), reports tabs — **only remove duplicate outer `overflow-x-auto`**, do not change table behavior.

```mermaid
flowchart TB
  subgraph before [Before]
    mainScroll["main overflow-auto"]
    pageWide["students page wider than viewport"]
    mainScroll --> pageWide
  end
  subgraph after [After]
    mainY["main overflow-y-auto overflow-x-hidden"]
    tableScroll["Table internal overflow-x-auto"]
    mainY --> tableScroll
  end
```

---

## Phase 2 — Groups mentor (read-only)

### API ([`api/src/modules/groups/routes.ts`](api/src/modules/groups/routes.ts))
- Extend `GET /api/groups/all` (and optionally `GET /api/groups`) `include`:
  ```ts
  mentor: { select: { id: true, name: true, email: true } }
  ```
- Map response: `mentor: { id, name, email } | null`

### Admin UI ([`groups.tsx`](admin/src/pages/admin/groups.tsx))
- Extend `Group` type with optional `mentor`
- On each group card: read-only row — **Mentor:** `mentor?.name ?? 'Unassigned'`
- In edit dialog: same read-only field with helper text (“Assign mentors on the Mentors page”)
- No mentor assignment on Groups page (keeps Mentors page as source of truth)

---

## Phase 3 — Per-course induction dates (provision in UI)

### Current state (no schema change needed)
- Dates stored per course in `course_program_settings` as `inductionStartDate` / `inductionEndDate` ([`api/src/lib/settings.ts`](api/src/lib/settings.ts))
- Admin Settings page already edits them for the **selected program scope** ([`settings.tsx`](admin/src/pages/admin/settings.tsx))

### Gaps to close

**A. Colleges / Courses management** ([`colleges.tsx`](admin/src/pages/admin/colleges.tsx) + [`api/src/modules/colleges/routes.ts`](api/src/modules/colleges/routes.ts))
- Add optional `inductionStartDate` / `inductionEndDate` to course create/patch API (writes `course_program_settings` keys, same validation as admin settings)
- Course edit dialog: date inputs with “clear both” behavior
- Course list row: show date range badge when set

**B. Program scope context** ([`program-scope.tsx`](admin/src/lib/program-scope.tsx))
- Fetch program window for active `courseId` via existing `GET /api/reports/program-window` (or lightweight new `GET /api/colleges/courses/:id/window`)
- Display under scope selector: `12 Mar 2026 – 18 Mar 2026` or `Dates not set`

**C. Student app awareness** (read-only)
- Add `GET /api/students/me/program-window` (or include in existing `/api/students/me` payload) using `loadProgramWindow(student.courseId)`
- Show induction period on [`student/src/pages/home.tsx`](student/src/pages/home.tsx) `ProgramHero` when dates exist

No Prisma migration required.

---

## Phase 4 — Scope-change screen blocker

### Implementation ([`program-scope.tsx`](admin/src/lib/program-scope.tsx) + new component)

**New:** `admin/src/components/scope-transition-overlay.tsx`
- Fixed overlay over `<main>` content (not sidebar): `bg-background/60 backdrop-blur-[2px]`, centered spinner + “Switching program…”
- `pointer-events: all` blocks clicks on stale data

**Provider changes:**
- Add `scopeTransitioning` state
- `applyScope` flow:
  1. Set `scopeTransitioning = true`
  2. Update scope snapshot + localStorage
  3. `await queryClient.invalidateQueries({ refetchType: 'active' })`
  4. Set `scopeTransitioning = false`
- Export `scopeTransitioning` from context

**Layout:** render `<ScopeTransitionOverlay />` inside `main`, above `<Outlet />`

Also invalidate on college change before apply is clicked? **No** — only block after Apply, when data actually switches.

---

## Phase 5 — Bento grid system (both apps)

### Shared pattern (duplicate per app — no shared package)

**New files:**
- `admin/src/components/bento-grid.tsx`
- `student/src/components/bento-grid.tsx`

```tsx
// BentoGrid: responsive CSS grid
// BentoCell: span props { col?: 1|2|3|4, row?: 1|2 } with breakpoints sm/md/lg/xl
```

**CSS** (both [`admin/src/index.css`](admin/src/index.css) + [`student/src/index.css`](student/src/index.css)):
- `.bento-grid` — `grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 auto-rows-[minmax(8rem,auto)]`
- `.bento-cell-span-2` etc. with responsive variants

**Apply everywhere** (replace ad-hoc `grid grid-cols-*` where cards/KPIs cluster):
- Admin: dashboard, leaderboards, reports overview, groups card grid, settings sections, attendance summary
- Student: home, leaderboard, profile sections, quiz/assessment list landing areas

Goal: consistent breakpoints and cell spanning, not a redesign of every page layout in one pass.

---

## Phase 6 — Micro-animations (lightweight, CSS-only)

Extend both apps' `index.css` (respect `prefers-reduced-motion`):

| Token | Use |
|-------|-----|
| `.press-scale` | Buttons on `:active` — `scale(0.98)` |
| `.hover-glow` | Cards — subtle ring/shadow transition |
| `.stagger-children` | List/card grids — `animation-delay` per child (max 6 items) |
| `.fade-slide-in` | Page sections (lighter than `enter-up`) |
| `.tab-highlight` | Nav active indicator transition |

Apply to:
- All `Button`, `Card` with `lift-card`, sidebar nav items, `ActionCard`, `KpiCard`, dialog open (existing), scope Apply button, bento cells on mount

**No** framer-motion or new npm deps (per secure-dependencies + existing CSS-first stack).

---

## Phase 7 — Project-wide visual factor

User requested visualization **everywhere** across admin + student. Strategy: **shared visual primitives first**, then sweep all route pages.

### New shared primitives (both apps, duplicated)

| Component | Purpose |
|-----------|---------|
| `StatRing` | Circular progress for % metrics (attendance, capacity) |
| `MetricTrend` | Sparkline-style mini bar from existing KPI data |
| `SectionHeader` | Title + accent gradient bar + optional icon |
| `VisualEmpty` | Illustrated empty state (large muted icon + gradient blob) |
| `PageShell` | Wraps page content: `enter-up` + optional hero stripe |

Enhance existing:
- [`kpi-card.tsx`](admin/src/components/kpi-card.tsx) — optional `StatRing`, gradient icon background
- [`program-hero.tsx`](student/src/components/program-hero.tsx) — `hero-mesh` subtle background, rank stats as bento cells
- [`action-cards.tsx`](student/src/components/action-cards.tsx) — status accent border (green/amber/gray) based on activity state

### Page sweep checklist

**Admin** (all routes under [`admin/src/pages/admin/`](admin/src/pages/admin/)):
- Dashboard, Students, Groups, Attendance, Quizzes, Reflections, Assessments, Activities, Leaderboards, Reports, Settings, Colleges, Mentors, Admins, Profile, Reattempt, QR pages — each gets `PageShell` + bento where cards exist + `SectionHeader` + improved empty/loading states

**Student** (all routes under [`student/src/pages/`](student/src/pages/)):
- Home, Attendance, Quizzes, Assessments, Reflections, Activities, Leaderboard, Profile, Registration, Mentor views — same treatment

**Chairman** (if still routed): minimal pass (archived module) — only layout consistency, no new features

### Visual language (consistent both apps)
- Gradient accent: `bg-gradient-brand` on section headers and hero strips
- KPI numerals: `font-display` + tone-colored icon circles (already in KpiCard)
- Cards: `lift-card hover-glow` + `shadow-card`
- Charts: keep Recharts on dashboard/reports; add `StatRing` where a single % is shown (group capacity, attendance %)

---

## Implementation order

```mermaid
flowchart LR
  p1[Phase1 Scope+Students fix]
  p2[Phase2 Groups mentor]
  p3[Phase3 Course dates UI]
  p4[Phase4 Scope blocker]
  p5[Phase5 BentoGrid shared]
  p6[Phase6 Animations CSS]
  p7[Phase7 Visual primitives sweep]
  p1 --> p4
  p2 --> p7
  p3 --> p4
  p5 --> p7
  p6 --> p7
  p4 --> p7
```

1. **Phase 1** — unblocks daily use (scope Apply + students table)
2. **Phases 2–3** — small API + targeted UI
3. **Phase 4** — depends on scope refactor from Phase 1
4. **Phases 5–6** — foundation tokens/components
5. **Phase 7** — systematic page sweep using primitives

---

## Testing checklist

- Students page: no horizontal page scroll at 1280px, 1024px, 768px; table scrolls internally; Apply always clickable
- Scope switch: overlay appears, no clicks on stale lists, data refreshes for new course
- Groups: mentor name shown; unassigned groups show “Unassigned”
- Course dates: set on Colleges → visible in scope header → Settings reflects same course → student home shows window
- Bento: dashboard + student home reflow correctly mobile → desktop
- Animations: disabled under `prefers-reduced-motion`
- Build: `npm run build` in `admin/` and `student/`; API tests unchanged except new groups mentor field assertion

---

## Out of scope

- New charting libraries or framer-motion
- Mentor assignment from Groups page (read-only only)
- Prisma schema / migration for dates (already per-course in settings table)
- Chairman module re-enablement
- `deploy/CHANGES.md` — frontend-only unless new API routes added (groups mentor + course date patch → API restart note only)
