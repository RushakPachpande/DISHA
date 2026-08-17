---
name: Chairman mapping import
overview: Add Excel/CSV import for chairman first-name mappings on the admin Chairman page, with sample download and the same Overwrite / Pass / Cancel confirm dialog used by Auto-map.
todos:
  - id: api-sample-import
    content: Add GET sample.xlsx and POST mappings/import with Overwrite/Pass persistence
    status: completed
  - id: admin-import-ui
    content: Add Download sample + Import mappings buttons and Overwrite/Pass/Cancel dialog on chairman page
    status: completed
isProject: false
---

# Chairman mapping Excel/CSV import

## Behavior

On the Name mappings tab (same toolbar as Auto-map), add:

- **Download sample** — fetches `GET /api/chairman/mappings/sample.xlsx`
- **Import mappings** — pick `.xlsx` / `.csv`, then open the same three-way confirm as Auto-map:
  - **Overwrite** — upsert every valid row; assign the video to all students whose first-name key matches (clears the other of file/URL)
  - **Pass** — create a mapping only when that first-name key has no row yet; assign only students who currently have no file and no URL
  - **Cancel** — close; no upload/request

Do **not** reset `chairmanVideoViewed` / `chairmanVideoPlaybackEnded`.

## Sheet format

Two columns (headers, case-insensitive):

| Column | Meaning |
|--------|---------|
| `firstName` | Given name / key (e.g. `Rahul`, `Venkatesh`) — normalized with existing `normalizeFirstNameKey` |
| `video` | Either an uploaded filename already in media (`Rahul.mp4`) **or** an `https://` link (Drive / YouTube / OneDrive / direct) |

Detection: if `video` starts with `http://` or `https://` → `URL` (validate with `assertChairmanVideoUrl`); else → `FILE` (validate with `assertChairmanFilename` so the file must already exist under `api/media/chairman/`).

Skip blank rows. Duplicate first names in the file: keep the **last** row. Invalid rows collect into `issues` and are skipped; valid rows still apply.

Sample workbook includes one FILE row and one URL row plus a short note row or comment-friendly example values.

## API ([`api/src/modules/chairman/routes.ts`](api/src/modules/chairman/routes.ts))

Mirror quiz import patterns in [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts) (ExcelJS + multer memory):

1. `GET /api/chairman/mappings/sample.xlsx` — admin; ExcelJS sheet with headers `firstName`, `video` and 2 example rows.
2. `POST /api/chairman/mappings/import` — admin; multipart `file` + body/query `mode: 'overwrite' | 'unassigned'`.
   - Parse `.xlsx` / `.csv` with ExcelJS (same approach as quiz `parseImportFile`).
   - Persist with the same rules as Auto-map’s Pass/Overwrite for catalog + student assignment (reuse helpers from [`api/src/lib/chairman.ts`](api/src/lib/chairman.ts) or a small `importChairmanMappings` next to `autoMapChairmanVideos`).
   - Response: `{ created, updated, studentsUpdated, issues: string[] }`.

No schema migration.

## Admin UI ([`admin/src/pages/admin/chairman.tsx`](admin/src/pages/admin/chairman.tsx))

- Hidden file input (`accept=".xlsx,.csv,text/csv,..."`).
- Buttons next to Auto-map: **Download sample**, **Import mappings**.
- Reuse the existing Auto-map `AlertDialog` pattern (or one shared dialog driven by `pendingImportFile`) with Cancel / Pass / Overwrite.
- On confirm: `FormData` with `file` + `mode`; toast summary; show issues in a small result dialog if any (same spirit as quiz import result); invalidate `chairman-videos` and `students`.

```mermaid
flowchart TD
  pick[Pick xlsx or csv]
  dlg[Overwrite Pass Cancel]
  parse[Server parse rows]
  upsert[Upsert mappings by mode]
  assign[Assign matching students by mode]
  pick --> dlg
  dlg -->|Cancel| stop[No request]
  dlg -->|Overwrite or Pass| parse
  parse --> upsert
  upsert --> assign
```

## Out of scope

Does not upload video binaries from the sheet — FILE rows must already be in the media folder (or use URL/Drive links). No student-app changes.
