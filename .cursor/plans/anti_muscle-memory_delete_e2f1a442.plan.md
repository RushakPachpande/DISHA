---
name: Anti muscle-memory delete
overview: Reposition only delete triggers and delete-confirmation actions away from rightmost/primary muscle-memory slots—using CSS order where possible so keyboard/focus semantics stay intact—without changing delete logic or non-delete controls.
todos:
  - id: confirm-dialog-delete-placement
    content: "ConfirmDialog: flex-row-reverse justify-between when confirmLabel matches delete"
    status: completed
  - id: delete-trigger-rows
    content: Reposition Delete to start in Groups card + matching table action clusters
    status: completed
  - id: rule-and-deploy
    content: Update compact-destructive-actions.mdc; deploy/CHANGES.md; validate
    status: completed
isProject: false
---

# Anti–muscle-memory Delete placement

## Current state

| Control | Location | Today |
|---------|----------|--------|
| Confirm Delete | [`admin/src/components/confirm-dialog.tsx`](admin/src/components/confirm-dialog.tsx) | Cancel then Confirm, `justify-end` → **Confirm is rightmost** (easy accidental click) |
| Confirm Delete (password) | [`admin/src/components/delete-user-dialog.tsx`](admin/src/components/delete-user-dialog.tsx) | Already **Delete permanently left / Cancel right** (`justify-between`, Cancel `autoFocus`) — **no layout change** |
| Main Delete (Groups card) | [`admin/src/pages/admin/groups.tsx`](admin/src/pages/admin/groups.tsx) | Edit then Delete → **Delete is rightmost** next to primary Edit |
| Table trash | Many admin tables | Trash usually **last** in the action cluster |

Student [`ConfirmDialog`](student/src/components/confirm-dialog.tsx) has no delete confirms (submit / sign-out / etc.) — **leave student alone**.

No frontend UI tests exist (only API tests). Do not add a new test harness for this.

## Approach

**Confirm Delete (ConfirmDialog only when the confirm is a delete):** detect delete via `/\bdelete\b/i.test(confirmLabel)` so Deactivate / Clear mark / other destructive confirms stay Cancel-left / Confirm-right.

Use **`flex-row-reverse` + `justify-between`** (full-width footer actions) so:

- Visual: Confirm Delete on the **left**, Cancel on the **right** (rightmost = safe cancel — matches DeleteUserDialog)
- DOM order unchanged: Cancel then Confirm → **tab order and focus sequence unchanged**

```tsx
const isDeleteConfirm = /\bdelete\b/i.test(confirmLabel);
// ...
<div
  className={cn(
    'flex gap-2',
    isDeleteConfirm ? 'w-full flex-row-reverse justify-between' : 'justify-end',
  )}
>
  <AlertDialogCancel ... />
  <AlertDialogAction ... />
</div>
```

**Main Delete in compact action rows:** keep Edit (or other non-delete actions) first in the DOM; wrap the row with `flex-row-reverse` (or put Delete first in DOM only where reverse is awkward) so the **destructive control is leftmost**, and the habitual rightmost slot is a non-destructive action (e.g. Edit). Preserve `min-w-0 flex-wrap` / icon-only Delete from the compact-delete rule.

Concrete trigger updates (Delete visual start, not end):

1. [`groups.tsx`](admin/src/pages/admin/groups.tsx) card footer — `flex-row-reverse` on the Edit+Delete row (Delete leftmost; Edit rightmost).
2. Compact table/list action clusters that end with trash after pencil (same pattern): e.g. specializations, colleges, attendance, chairman mappings, quiz/reflection/assessment detail question rows, settings locations — only reorder/reverse **within that action `flex`**, do not move bulk `TableSelectBar` buttons or “Delete permanently” danger-zone footers that are already start-aligned (e.g. [`student-edit-dialog.tsx`](admin/src/components/student-edit-dialog.tsx)).

**Out of scope:** Deactivate confirms, Save/Cancel, TableSelectBar layout, DeleteUserDialog footer, API/business logic, new confirmation steps, student app.

## Docs

Extend [`.cursor/rules/compact-destructive-actions.mdc`](.cursor/rules/compact-destructive-actions.mdc) with placement: delete triggers left of primary actions in tight rows; delete confirms left / cancel right (via ConfirmDialog delete-label rule).

## Validation

- `npm run check` (or admin typecheck/lint/prettier on touched files if root format noise persists).
- Append [`deploy/CHANGES.md`](deploy/CHANGES.md): admin rebuild only.

## Post-implement brief (for final reply)

- Files changed + how Confirm/Delete were moved + why (rightmost is no longer delete) + tests: none added (no UI test suite).
