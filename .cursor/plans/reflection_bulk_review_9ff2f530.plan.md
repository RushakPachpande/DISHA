---
name: Reflection bulk review
overview: Keep per-reflection Excel/CSV export (already present, aligned with quizzes) and add a server-backed Approve all / Reject all action on a reflection’s pending answers, with a confirmation dialog.
todos:
  - id: bulk-api
    content: Add POST /api/reflections/admin/:id/reviews/bulk for pending_review answers only
    status: completed
  - id: detail-ui
    content: Add Approve all / Reject all with ConfirmDialog on the Pending review card; align Excel/CSV export labels with quiz
    status: completed
  - id: deploy-log
    content: Append VPS steps to deploy/CHANGES.md
    status: completed
isProject: false
---

# Reflection export + bulk review

## Export (already exists; align with quiz)

Per-reflection export is already wired:

- List: download icon + Excel/CSV popover in [`admin/src/pages/admin/reflections.tsx`](admin/src/pages/admin/reflections.tsx) via `FormatExportMenu` → `GET /api/reflections/admin/:id/export`
- Detail: Excel + CSV buttons in [`admin/src/pages/admin/reflection-detail.tsx`](admin/src/pages/admin/reflection-detail.tsx)

That API 404’d until the reflections router remount hotfix. No new export endpoint.

On the detail page, match quiz labeling: replace “Export submissions” / “CSV” with labeled **Excel** and **CSV** buttons (reuse [`FormatExportButtons`](admin/src/components/format-export-menu.tsx)), still disabled when there are no submissions.

## Bulk approve / reject (new)

Only answers with `reviewStatus === 'pending_review'` change. Auto-pass and already reviewed answers stay as-is.

```mermaid
flowchart LR
  pending[pending_review] --> approve[approved]
  pending --> reject[rejected]
  autoPassed[auto_passed] -.-> stay[unchanged]
  reviewed[approved_or_rejected] -.-> stay
```

### API

Add next to the existing single-answer review in [`api/src/modules/reflections/routes.ts`](api/src/modules/reflections/routes.ts):

`POST /api/reflections/admin/:id/reviews/bulk`

- Auth: `requireAuth` + `requireAdmin`
- Body: `{ decision: 'approved' | 'rejected' }` (reuse `reviewSchema.pick({ decision })`)
- 404 if the reflection does not exist
- `updateMany` answers where `reviewStatus` is `pending_review` and `submission.reflectionId` is `:id`
- Set `reviewStatus`, `reviewedAt = now()` (leave `reviewNotes` null)
- Return `{ updated: number }`

Same rule as single review: only pending rows are eligible.

### Admin UI

On [`admin/src/pages/admin/reflection-detail.tsx`](admin/src/pages/admin/reflection-detail.tsx), in the **Pending review** card header (only when `pendingReviews.length > 0`):

- **Approve all** and **Reject all**
- Existing [`ConfirmDialog`](admin/src/components/confirm-dialog.tsx): e.g. “Approve all 42 pending answers? Auto-passed and already reviewed answers will not change.”
- Reject uses `variant="destructive"`
- After success: toast with count, invalidate `['reflection-responses', id]`

Individual Approve / Reject on each pending card stays.

## Deploy

Append to [`deploy/CHANGES.md`](deploy/CHANGES.md): pull → restart API → rebuild admin. No migration, no new env vars.
