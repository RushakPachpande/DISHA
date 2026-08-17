---
name: Import prune mapping fixes
overview: Fix Excel import turning Rahul.mp4 into first-name key rahulmp, add bulk delete for chairman mappings, and expand prune:all to wipe operational data while keeping admin users, specializations, and settings—including on production via the existing prune password.
todos:
  - id: fix-import-mp
    content: Strip .mp4 from import firstName before normalizeFirstNameKey; derive key from filename when firstName empty
    status: completed
  - id: bulk-delete-mappings
    content: Add bulk Delete selected mappings with confirm dialog on chairman mappings tab
    status: completed
  - id: expand-prune-all
    content: Expand pruneAll to wipe students/groups/quizzes/chairman; allow prune:all in production with password
    status: completed
isProject: false
---

# Fix import keys, delete mappings, expand prune-all

## 1. First name getting `mp` appended

`normalizeFirstNameKey("Rahul.mp4")` strips non-letters and becomes `rahulmp` (the `.mp4` extension is not treated as an extension). Import already stores the file from the `video` column; if `firstName` is also `Rahul.mp4` (or Excel pasted the filename there), the mapping label shows `rahulmp`.

In [`api/src/lib/chairman.ts`](api/src/lib/chairman.ts) `importChairmanMappings`, strip a trailing `.mp4` (case-insensitive) from `firstName` **before** `normalizeFirstNameKey`. If `firstName` is empty and `video` is a media filename, derive the key from the file stem (`Rahul.mp4` → `rahul`). Links still require an explicit first name.

Existing bad rows (`rahulmp`) are not auto-migrated; re-import Overwrite after the fix (or delete and import again).

## 2. Delete mappings button

Per-row trash already exists. Add **Delete** on the mappings [`TableSelectBar`](admin/src/pages/admin/chairman.tsx) (next to Activate / Deactivate) with a confirm dialog. Call existing `DELETE /api/chairman/videos/:id` for each selected id (same pattern as bulk activate). Student assignments stay unchanged, matching the current single-delete copy.

## 3. Prune all data except admin (and keep settings)

Today [`pruneAll`](api/src/lib/dev-prune.ts) only clears attendance + quiz attempts. Expand it to a reset of operational data:

**Delete:** students (cascades student sessions), groups, quizzes (cascades questions/options/attempts), attendance sessions/records, reattempt grants, chairman video mappings, leftover student responses/attempts.

**Keep:** all `AdminUser` rows, specializations, `SystemSetting` (campus/geofence/chairman flags). Do **not** delete files under `api/media/chairman/`.

Delete order must respect FKs (responses → attempts → grants → attendance records → sessions → quizzes → students → groups → chairman videos).

**Production:** `assertDevMode()` currently blocks this on the VPS. For `target === 'all'` only, skip the NODE_ENV check so `npm run prune:all` from `api/` works in production after the prune password prompt. Other prune targets stay development-only. Admin Dev Tools UI and `/api/dev` stay hidden in production builds; operators use the CLI.

Update Dev Tools copy for **Prune all** so it matches the new scope. Add a short note to [`VPS_API_DEPLOYMENT.md`](VPS_API_DEPLOYMENT.md) that `cd api && npm run prune:all` resets student/content data and keeps admin + specializations + settings.
