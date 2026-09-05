---
name: Table-only mobile refactor
overview: Remove admin’s desktop-table / mobile-RecordCard swap (`ResponsiveRecordList`) so the same table renders at all breakpoints, then harden the shared Table primitive with contained horizontal scroll, mobile cell dividers, denser padding, and selective sticky/optional columns—without touching genuine Card UI.
todos:
  - id: harden-table-primitives
    content: "Enhance admin + student Table: scroll container, mobile dividers, denser padding, optional minWidth + stickyFirst"
    status: completed
  - id: unwrap-responsive-lists
    content: Replace all ResponsiveRecordList usages with table-only markup; delete RecordCard branches/helpers
    status: completed
  - id: delete-swap-module
    content: Remove responsive-record-list.tsx once unused
    status: completed
  - id: wide-table-tuning
    content: Apply stickyFirst/minWidth and minimal optional-column hides on widest tables only
    status: completed
  - id: visual-qa
    content: Verify key screens at 320–414, 768, desktop; no page overflow; states/sort/actions OK
    status: completed
  - id: deploy-changelog
    content: Append deploy/CHANGES.md for admin + student rebuild
    status: completed
isProject: false
---

# Responsive Table-Only Mobile Refactor

## Audit result (complete)

The table→card pattern is **centralized** in [`admin/src/components/responsive-record-list.tsx`](admin/src/components/responsive-record-list.tsx):

```tsx
<div className="hidden md:block">{table}</div>
<div className="flex flex-col gap-3 md:hidden">{cards}</div>
```

**Student app:** no `ResponsiveRecordList` / `RecordCard`. Out of scope for card removal; still get shared mobile table polish on the student `Table` primitive.

**Genuine cards (KEEP):** dashboard KPI `Card`s, `LeaderboardCard` chrome, dialogs, heatmap, occupancy lists, shadcn `Card` elsewhere. Only remove `RecordCard` rows that mirror a desktop table.

### Affected admin screens (unwrap `ResponsiveRecordList` + delete `cards` / `RecordCard`)

| Screen | File | ~Cols | Sticky? |
|--------|------|-------|---------|
| Students | [`students.tsx`](admin/src/pages/admin/students.tsx) | up to 12+ | Yes (2 if select) |
| Reports student | [`reports-student-tab.tsx`](admin/src/pages/admin/reports-student-tab.tsx) | ~10 | Yes |
| Reports attendance | [`reports-attendance-tab.tsx`](admin/src/pages/admin/reports-attendance-tab.tsx) | ~9 | Yes |
| Leaderboards | [`leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx) | 6–8 | Yes |
| Dashboard LBs | [`dashboard.tsx`](admin/src/pages/admin/dashboard.tsx) | 6 | Yes |
| Activities | [`activities.tsx`](admin/src/pages/admin/activities.tsx) | ~8 | Yes |
| Attendance | [`attendance.tsx`](admin/src/pages/admin/attendance.tsx) | ~7 | Yes |
| Quiz attempts | [`quiz-detail.tsx`](admin/src/pages/admin/quiz-detail.tsx) | ~7 | Yes |
| Reattempt | [`reattempt.tsx`](admin/src/pages/admin/reattempt.tsx) | ~7 | Yes |
| Admins | [`admins.tsx`](admin/src/pages/admin/admins.tsx) | ~7 | Yes |
| Mentors | [`mentors.tsx`](admin/src/pages/admin/mentors.tsx) | ~6 | Yes |
| Reflections | [`reflections.tsx`](admin/src/pages/admin/reflections.tsx) | ~6 | Yes |
| Activity detail | [`activity-detail.tsx`](admin/src/pages/admin/activity-detail.tsx) | 5–6 ×2 | Borderline |
| Chairman | [`chairman.tsx`](admin/src/pages/admin/chairman.tsx) | 5–6 ×2 | No (existing hide) |
| Quizzes / assessments / chairmen / colleges / specializations / assessment-detail | respective pages | 3–6 | No |

**Already table-only (no card swap):** [`reports-group-matrix.tsx`](admin/src/pages/admin/reports-group-matrix.tsx), [`reports-group-detail.tsx`](admin/src/pages/admin/reports-group-detail.tsx), quiz questions table, colleges nested programs, dialog/history tables. They still benefit from primitive CSS (dividers / scroll).

**Keep as-is:** [`TableSortSelect`](admin/src/components/table-sort-select.tsx) (`md:hidden`) — still useful for sorting when the header row is off-screen while swiping; does not require cards. Existing `hidden sm/md/lg:table-cell` on chairman students + reattempt Group stays.

```mermaid
flowchart LR
  before["Before: ResponsiveRecordList"] --> desk["md+: Table"]
  before --> mob["lt md: RecordCard"]
  after["After: single Table"] --> desk2["All viewports: Table"]
  desk2 --> fit["Fits width"]
  desk2 --> scroll["overflow-x on Table wrapper"]
```

## Implementation approach

### 1. Harden table primitives (source of scroll + mobile polish)

Update both:

- [`admin/src/components/ui/table.tsx`](admin/src/components/ui/table.tsx) (already wraps `<table>` in `overflow-x-auto`)
- [`student/src/components/ui/table.tsx`](student/src/components/ui/table.tsx) (add the same wrapper so callers need not invent one)

**Wrapper (table-container):**

- `w-full max-w-full overflow-x-auto overflow-y-hidden` + touch scrolling
- Do **not** change `body` / page overflow; layout already uses [`overflow-x-hidden` on main](admin/src/pages/admin/layout.tsx)

**Optional props on `Table`:**

- `minWidth?: string` — e.g. `min-w-[40rem]` only where columns need it (derive from count; not one global value)
- `stickyFirst?: boolean | number` — `true`/`1` sticks first column; `2` when leading checkbox so Name stays visible (`th/td:nth-child(-n+2)`). Opaque `bg-card` (or `bg-background`), higher z-index on header. Use only on wide tables in the inventory above.

**Mobile-only vertical dividers** (adjacent siblings, not boxed cells), using existing `--border` / `border` token:

```css
/* conceptually via Tailwind on table under max-md */
th + th, td + td { border-left: 1px solid var(--border); }
```

**Mobile density:** slightly reduce `TableHead`/`TableCell` padding under `max-md` (e.g. `max-md:px-2.5 max-md:py-2.5`) without crushing touch targets.

**Alignment:** leave existing `align` / `wrap` props from the completed alignment plan unchanged.

### 2. Unwrap every `ResponsiveRecordList` call site

For each affected page:

1. Replace `<ResponsiveRecordList table={…} cards={…} />` with the former `table` subtree only.
2. Delete the entire `cards` / `RecordCard` JSX and helper renderers used only for cards (e.g. `renderAdminCards`).
3. Drop imports of `RecordCard` / `ResponsiveRecordList`.
4. Keep outer chrome: `rounded-lg border`, section headers (admins dual sections), empty/loading/error, selection bars, `TableSortSelect`, SortableHead.
5. Avoid **double** scroll wrappers: prefer one overflow owner — the `Table` primitive — and keep decorative `rounded-lg border` on an outer `div` **without** a second `overflow-x-auto` where redundant.

**Dashboard:** keep `LeaderboardCard` `Card` shell; remove only inner `RecordCard` maps and the `ResponsiveRecordList` branch.

### 3. Delete the swap module

After zero imports remain, delete [`admin/src/components/responsive-record-list.tsx`](admin/src/components/responsive-record-list.tsx).

### 4. Column strategy (deliberate, minimal)

- Prefer horizontal swipe over hiding primary data.
- Keep existing breakpoint hides (chairman email/group, reattempt Group).
- Add `max-sm:hidden` / `hidden max-sm:table-cell` **only** for clearly secondary columns on the widest lists if still unusable after scroll (candidates: reports “Last 4 Days” detail density, optional college email on students when picker already allows hide). Do not hide Name / Status / primary % / Actions.

### 5. Visual QA (required before done)

Browser-check affected lists at **320 / 360 / 375 / 390 / 414 / 768 / desktop**:

- No page-level horizontal scroll; swipe only inside table container
- Subtle `|`-style column dividers on mobile (not full cell boxes)
- Sticky identity column where enabled; no bleed under sticky cells in light/dark
- Sorting, filters, pagination, selection, row actions, loading/empty/colSpan states intact
- Genuine dashboard/summary cards unchanged

Skills to follow during implementation: project/global `ui-styling`, `frontend-design`, `responsive-testing`, `shadcn` (primitives only).

### 6. Deploy note

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): rebuild + re-serve **admin** and **student** (frontend-only; no API/migration).

## Out of scope

- Removing or redesigning non-table Cards
- New table library / shared monorepo package
- Custom JS swipe
- Redesigning desktop table chrome
- API / schema changes
