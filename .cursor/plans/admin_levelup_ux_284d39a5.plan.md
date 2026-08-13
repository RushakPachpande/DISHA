---
name: Admin LevelUP UX
overview: Port LevelUP admin patterns (edit dialogs, page-scoped select + bulk update, 1s search debounce, ConfirmDialog, Lucide action icons) into the induction admin — focused on students and chairman video mapping, with light edit polish on groups/specializations. No imports from reference-apps.
todos:
  - id: shared-kit
    content: Add shadcn checkbox + alert-dialog; implement useDebounce (1s) and ConfirmDialog in admin/
    status: completed
  - id: students-api
    content: Expand PATCH /api/students/:id (profile + video) and add POST /api/students/bulk-update
    status: completed
  - id: chairman-api
    content: Add chairman PATCH/DELETE /videos/:id, GET /files, POST /videos/:id/apply
    status: completed
  - id: students-ui
    content: "Students page: debounce, filters, pagination, edit Dialog, select + bulk, icons"
    status: completed
  - id: chairman-ui
    content: "Chairman page: mapping CRUD, upload, apply-to-matching, per-student/bulk assign"
    status: completed
  - id: groups-specs-settings
    content: Edit dialogs for groups/specializations; genericVideoFilename on settings
    status: completed
isProject: false
---

# Admin editing, mapping, and LevelUP UX

LevelUP has **no video-to-student mapping**. What we will port are its admin UX patterns: edit Dialog, page-scoped checkboxes + bulk bar, 1s search debounce, ConfirmDialog, Lucide action icons. Chairman mapping is Induction-specific and will be built on top of the existing `ChairmanVideo` catalog + `Student.chairmanVideoFilename` snapshot.

**Out of this pass:** quiz/question editor overhaul, attendance session edit, CSV import, student create/hard-delete, TOTP/notifications, password-gated bulk (LevelUP uses it for multi-tenant schools; Induction is a single admin and ~80 students — ConfirmDialog is enough).

Do **not** import from [`reference-apps/LevelUP`](reference-apps/LevelUP). Reimplement small helpers inside `admin/` and `api/`.

```mermaid
flowchart TB
  subgraph catalog [First-name catalog]
    CV[ChairmanVideo firstNameKey to filename]
  end
  subgraph students [Student snapshot]
    S[Student.chairmanVideoFilename]
  end
  Resolve[resolveChairmanVideo on profile save]
  AdminMap[Admin assign or bulk set filename]
  Apply[Apply mapping to matching names]
  CV --> Resolve
  Resolve --> S
  AdminMap --> S
  CV --> Apply
  Apply --> S
```

## 1. Shared admin kit (reimplement, do not copy packages)

Add missing shadcn primitives in `admin/` via CLI: `checkbox`, `alert-dialog`. `Select` and `Dialog` already exist — use them instead of native `<select>`.

New files in `admin/` (patterns from LevelUP, written locally):

- [`admin/src/hooks/use-debounce.ts`](admin/src/hooks/use-debounce.ts) — default **1000ms**, same as LevelUP admin
- [`admin/src/components/confirm-dialog.tsx`](admin/src/components/confirm-dialog.tsx) — AlertDialog wrapper for deactivate / bulk / delete
- Keep using existing [`Table`](admin/src/components/ui/table.tsx); add a small pagination footer on students (page + pageSize). No need for a full DataTable abstraction unless it stays tiny.

Search pattern everywhere it is used:

```ts
const [q, setQ] = useState('');
const searchQ = useDebounce(q, 1000).trim();
// queryKey uses searchQ only; placeholderData: keepPreviousData
```

**Icons:** Lucide on actions (`Pencil`, `Trash2`, `Search`, `FilterX`, `Plus`, `Upload`, `UserX`/`UserCog`, `X`). Icon + short label on `sm+`; `size="icon"` + `aria-label` on xs. Match existing [`layout.tsx`](admin/src/pages/admin/layout.tsx) chrome.

## 2. Students API — expand edit + bulk

Today [`adminPatchSchema`](api/src/modules/students/routes.ts) only allows `isActive`, `groupId`, `password`.

**Expand `PATCH /api/students/:id`** (server-validated):

- `fullName`, `email`, `phone` — normalize + uniqueness like register ([`normalize.ts`](api/src/lib/normalize.ts)); 409 on duplicate
- `specializationId` — must be an active specialization (or null)
- `chairmanVideoFilename` — `null` to clear; otherwise `path.basename` + file must exist on disk
- `chairmanVideoViewed` — optional boolean (admin can require re-watch)
- Keep existing `isActive` / `groupId` (capacity transaction) / `password` (hash + `sessionVersion++`)

**Do not** auto-re-resolve video when name changes. Admin assignment is explicit. Optional helper on the same PATCH: `reResolveVideo: true` runs `resolveChairmanVideo(fullName)` and writes the result.

**New `POST /api/students/bulk-update`:**

```ts
{ ids: uuid[] /* 1–100 */, groupId?, specializationId?, isActive?, chairmanVideoFilename?, chairmanVideoViewed? }
```

At least one field required. All-or-nothing: if group assign would overflow capacity, `409 GROUP_FULL` and change nothing. Validate every id exists. No admin-password re-entry.

List already supports `q`, `groupId`, `page`, `pageSize`, `total` — UI will start using them. Return `chairmanVideoFilename` / `chairmanVideoViewed` (already in `publicStudent`).

No Prisma migration — fields already exist on `Student`.

## 3. Students UI — LevelUP-style list

Rewrite [`admin/src/pages/admin/students.tsx`](admin/src/pages/admin/students.tsx):

- Debounced search (`Search` icon, `FilterX` to clear)
- Group filter (API `groupId` already exists)
- Pagination (10/20/50, use `total`)
- Columns: checkbox, name, email, phone, specialization, group, video filename, status, actions
- **Edit Dialog** (LevelUP student pattern): name, email, phone, specialization Select, group Select (allow Unassigned → `groupId: null`), video Select from `GET /api/chairman/files`, “viewed” toggle, password reset field, save
- ConfirmDialog before deactivate
- **Page-scoped selection**: header checkbox (checked / indeterminate); clear selection when search/filter/page/limit changes
- Bulk bar when `selectedCount > 0`: Clear · Edit selected · Deactivate selected
- Bulk edit Dialog: sentinels for “No change” on group / specialization / status / video; Apply disabled until at least one field changes

## 4. Chairman mappings — catalog CRUD + student assign

**API** ([`api/src/modules/chairman/routes.ts`](api/src/modules/chairman/routes.ts)):

- Keep `POST /videos` upsert for create
- Add `PATCH /videos/:id` — `firstNameKey` (unique, lowercased), `filename`, `active`
- Add `DELETE /videos/:id` — remove catalog row only (do not wipe student snapshots unless asked)
- Add `GET /files` — list `*.mp4` in `api/media/chairman/` for Select dropdowns
- Add `POST /videos/:id/apply` — set `chairmanVideoFilename` on students whose `normalizeFirstNameKey(fullName)` matches; optional `resetViewed: true`
- Wire existing `POST /upload` from the UI (already implemented, unused)

**UI** ([`admin/src/pages/admin/chairman.tsx`](admin/src/pages/admin/chairman.tsx)) — two tabs:

1. **Name mappings** — table of `firstNameKey → filename` + active + file-exists; create row (key + file Select + upload); Pencil edit Dialog; toggle active; ConfirmDialog delete; “Apply to matching students”
2. **Students** — same debounced student list (reuse query); per-row video Select + save; checkboxes + bulk “Set video for selected”

Changing a catalog row does **not** silently rewrite existing students; admin must click Apply or assign manually.

## 5. Light edit on groups and specializations

APIs already accept full PATCH. UI only edits capacity / active today.

- [`admin/src/pages/admin/groups.tsx`](admin/src/pages/admin/groups.tsx) — Pencil Dialog: name, code, capacity, active; Confirm before deactivate
- [`admin/src/pages/admin/specializations.tsx`](admin/src/pages/admin/specializations.tsx) — Pencil Dialog: rename; Confirm before deactivate (existing `DELETE` is soft)

## 6. Settings small fix

Add `genericVideoFilename` Select (from `GET /api/chairman/files`) on [`admin/src/pages/admin/settings.tsx`](admin/src/pages/admin/settings.tsx). Replace raw checkboxes with shadcn `Checkbox`.

## 7. Explicitly not porting

| LevelUP feature | Why skip |
|---|---|
| Password on bulk mutate | Single-admin cohort; ConfirmDialog is enough |
| Student CSV/XLSX import + create | Self-registration is the product rule |
| Assessment subject drag-mapping | No equivalent entity |
| Quiz/question Sheet CRUD | Separate pass; detail page already partial |
| 2FA, notifications, avatars | Out of induction scope |
| Hard-delete students | Attendance + attempts history |

## Implementation order

1. shadcn `checkbox` + `alert-dialog`; `useDebounce` + `ConfirmDialog`
2. API: student PATCH expand + bulk-update; chairman PATCH/DELETE/files/apply
3. Students page (edit + debounce + select/bulk + icons)
4. Chairman page (catalog CRUD + upload + student assign)
5. Groups / specializations edit dialogs + settings generic filename
6. `npx tsc --noEmit` in `api/` and `admin/`; no persistent dev servers
