---
name: Table Cell Alignment
overview: "Apply a clear content-type alignment system across admin and student tables: left+wrap for text, right for numbers, center for badges/icons/actions/checkboxes—via Table align/wrap props and a full call-site pass."
todos:
  - id: table-align-primitives
    content: Add align (+ wrap) props to admin/student TableHead/TableCell; SortableHead supports start/end
    status: completed
  - id: table-align-admin
    content: Apply content-type alignment rules across all admin table consumers
    status: completed
  - id: table-align-student
    content: Apply the same rules across all student table consumers
    status: completed
  - id: table-align-deploy
    content: Append deploy/CHANGES.md for admin + student rebuild
    status: completed
isProject: false
---

# Table Cell Alignment (All Apps)

## Suggested refinements (to the rule table)

Your matrix matches industry practice. For Induction specifically, lock these decisions:

1. **Dates / times → left** (not center). Window ranges and datetime strings are multi-token text (`12 Aug – 15 Aug`, `formatDisplayDateTimeRange`); left keeps them scannable like titles.
2. **Actions → center** (not right). Existing action icon clusters are centered and predictable; switching to right would reflow many columns for little gain.
3. **Currency → right** (rule kept). No real currency columns today; if added later, use `align="end"` + `tabular-nums`.
4. **Rank chips → center** (treat like icons/badges).
5. **Metric counts** (`memberCount`, attempt totals, scores, %) → **right**, even when short.
6. **Wrap only on prose/text columns** (names, emails, titles). Dates and codes stay single-line; do not force wrap on every `align="start"` cell.

## Locked alignment rules

| Content type | Alignment | Prop | Examples in this app |
|---|---|---|---|
| Text / names / emails / titles | Left + wrap | `align="start" wrap` | Student name, email, quiz/reflection/activity title, group/college name as label |
| Numbers / scores / % / metric counts | Right | `align="end"` + `tabular-nums` | Score, total, percentage, member count, quiz counts |
| Currency | Right | `align="end"` | (none today; future) |
| Dates / times / windows | Left | `align="start"` (no wrap) | Program window, attendance day, createdAt displays |
| Status badges | Center | default / `align="center"` | Published, draft, Present/Absent |
| Icons / rank badges | Center | default | `RankBadge`, icon-only cells |
| Actions | Center | default | Row action button groups |
| Checkbox / select | Center | default | Bulk select columns |

Headers always match the body alignment of that column (including `SortableHead`).

## Approach

1. Keep **`TableHead` / `TableCell` default = `center`** so badges, ranks, actions, and checkboxes need no change.
2. Add **`align?: 'start' | 'center' | 'end'`** and **`wrap?: boolean`** on both primitives in admin + student (duplicated; no shared package).
3. Sweep every `@/components/ui/table` consumer and set props per the table above.
4. Prefer wrap over truncate for name/title columns; avoid clipping into the next cell.

## Primitive changes

Files:

- [`admin/src/components/ui/table.tsx`](admin/src/components/ui/table.tsx)
- [`student/src/components/ui/table.tsx`](student/src/components/ui/table.tsx)

```tsx
type TableAlign = 'start' | 'center' | 'end';

const alignClass: Record<TableAlign, string> = {
  start: 'text-left [&>button]:mx-0 [&>button]:mr-auto [&>div]:justify-start',
  center: 'text-center [&>button]:mx-auto [&>div]:justify-center',
  end: 'text-right [&>button]:mx-0 [&>button]:ml-auto [&>div]:justify-end',
};

// wrap (TableCell only, when align=start for prose):
// 'max-w-[14rem] sm:max-w-[18rem] break-words whitespace-normal'
```

[`admin/src/components/sortable-head.tsx`](admin/src/components/sortable-head.tsx): add optional `align?: 'start' | 'center' | 'end'` so the sort control uses `justify-start` / `justify-center` / `justify-end` instead of always centering.

## Call-site pattern

```tsx
{/* Text */}
<TableHead align="start">Student</TableHead>
<TableCell align="start" wrap>
  <p className="font-medium">{name}</p>
  <p className="text-xs text-muted-foreground break-all">{email}</p>
</TableCell>

{/* Date / window */}
<TableHead align="start">Window</TableHead>
<TableCell align="start">{windowLabel}</TableCell>

{/* Number */}
<TableHead align="end">Score</TableHead>
<TableCell align="end" className="tabular-nums">{score}</TableCell>

{/* Status / actions / rank — omit align (center default) */}
<TableHead>Status</TableHead>
<TableCell><Badge … /></TableCell>
```

Remove redundant hand-rolled `text-left` / `[&>div]:justify-start` once the prop covers them.

## Scope of call-site pass

**Admin** — every page/dialog importing `@/components/ui/table`, including: students, admins, mentors, chairmen, colleges, specializations, quizzes, quiz-detail, reflections, reflection-detail, activities, activity-detail, attendance, assessments, leaderboards, dashboard, reports tabs, reattempt, chairman mappings, etc.

**Student** — every table consumer (leaderboard and any other `@/components/ui/table` usage).

## Wrap vs truncate

- **Names / titles / emails:** `wrap` + `break-words`; no `overflow-hidden` that clips into the next column.
- **Dates:** left, single line (wrap off).
- Keep one-line `truncate` only where a dense layout already requires it **and** a `title=` tooltip is present; otherwise convert name/title columns to wrap.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): rebuild + re-serve **admin** and **student**.

## Out of scope

- Mobile `RecordCard` layout redesign
- Sort/filter logic or API changes
- Introducing currency formatting (rule only, for future)
