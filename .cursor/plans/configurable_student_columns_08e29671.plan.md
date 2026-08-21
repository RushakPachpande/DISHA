---
name: Configurable student columns
overview: Add a Registered column on the Students list (from `createdAt`) and a reusable Configure Columns dialog so admins can show or hide table fields. Wire it on Students now; other lists can reuse the same components later.
todos:
  - id: api-createdAt
    content: Expose createdAt on GET /api/students and add registered sort
    status: completed
  - id: column-config-ui
    content: Add useColumnConfig + ConfigureColumnsDialog
    status: completed
  - id: students-wire
    content: Wire Students table/cards, Registered column, Columns button
    status: completed
  - id: deploy-notes
    content: Append deploy/CHANGES.md for API + admin rebuild
    status: completed
isProject: false
---

# Configurable columns and registered date

## Data: registration date

There is no separate registration field. Use [`Student.createdAt`](api/prisma/schema.prisma) (account created / imported).

[`publicStudent`](api/src/lib/onboarding.ts) is also used for student `/me`, so **do not** add `createdAt` there. Include it only on the admin list:

- In [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts) `GET /api/students`, map:

```ts
{ ...publicStudent(s), createdAt: s.createdAt.toISOString() }
```

- Allow `sortBy=registered` in `STUDENT_SORT` and `studentListOrderBy` (`orderBy: { createdAt: sortDir }`). Default unsorted order stays `createdAt desc` (“Newest first”).

- Admin [`students.tsx`](admin/src/pages/admin/students.tsx): add `createdAt` to the `Student` type; render with [`formatDisplayDate`](admin/src/lib/format-datetime.ts) (IST calendar day, e.g. `21 Aug 2026`).

- Add **Registered** to the desktop table, mobile cards, and `STUDENT_SORT_OPTIONS`.

## Reusable UI (admin only)

New pieces, no cross-app sharing:

- [`admin/src/hooks/use-column-config.ts`](admin/src/hooks/use-column-config.ts) — persist visible column ids in `localStorage` (key per page, e.g. `pgdm.admin.columns.students`). Invalid saved ids ignored; missing key uses defaults.
- [`admin/src/components/configure-columns-dialog.tsx`](admin/src/components/configure-columns-dialog.tsx) — Dialog matching the screenshot: title, search, checkbox list, locked rows disabled, **Reset** (restore defaults) and **Apply** (commit draft). No hard max of 9: this table already has more fields than that; copy: “Choose which columns to display.”
- A **Columns** outline button on the Students filter row (next to sort / clear). No overflow menu unless we later group it with exports.

Use existing shadcn **Dialog**, **Checkbox**, **Input**, **Button**. Do not add a new registry unless something is missing.

```mermaid
flowchart LR
  btn[Columns button] --> dialog[ConfigureColumnsDialog]
  dialog --> hook[useColumnConfig]
  hook --> ls[localStorage]
  hook --> table[Students table heads and cells]
```

## Wire Students

Keep [`ResponsiveRecordList`](admin/src/components/responsive-record-list.tsx) as a layout wrapper. Do not turn every admin list into a generic data grid in this pass.

In [`students.tsx`](admin/src/pages/admin/students.tsx):

- Column catalog (ids + labels). **Locked:** select checkbox, Name, Actions (always on).
- **Configurable:** Email, College email, Phone, Specialization, College, Group, Video, Medical, Status, Registered.
- **Defaults:** all current columns **plus Registered visible**. Replace `hidden md/lg/xl:table-cell` with “visible if selected” so `md+` uses the user’s set and horizontal scroll if needed.
- Render header/cell only when `visible.has(id)`. Skeleton `colSpan` from visible count.
- Mobile cards stay compact (name, email, group, college, medical, status) **plus** registered date. Cards are not fully configurable in this pass.

## Out of scope

- Other `ResponsiveRecordList` pages (admins, quizzes, reports, etc.) — hook + dialog are reusable; not wired yet.
- Student roster Excel/CSV export columns.
- Changing student `/me` payload.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull, restart API, rebuild/re-serve admin. No migration, no new env vars.