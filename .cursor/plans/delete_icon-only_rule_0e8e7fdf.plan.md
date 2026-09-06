---
name: Delete icon-only rule
overview: Fix Groups card overflow by making Delete icon-only in constrained action rows, and add a Cursor layout rule so future UI follows the same pattern across admin/student.
todos:
  - id: fix-groups-delete
    content: Make Groups card Delete icon-only + harden action row flex classes
    status: completed
  - id: add-cursor-rule
    content: Add compact-destructive-actions.mdc layout rule for admin/student TSX
    status: completed
  - id: validate-deploy
    content: Run npm run check; append deploy/CHANGES.md for admin rebuild
    status: completed
isProject: false
---

# Compact Delete actions (icon-only in tight rows)

## Problem

On Groups cards ([`admin/src/pages/admin/groups.tsx`](admin/src/pages/admin/groups.tsx)), Edit + Delete both use `size="sm"` with text labels. In the `xl:grid-cols-3` bento layout the row overflows and the Delete button clips past the card edge.

Table row actions elsewhere already follow the correct pattern (icon-only `Trash2` + `aria-label`). Student app has no Delete/Trash actions.

## Approach

**Always icon-only Delete in constrained card/footer action rows** (not a breakpoint hide). Keep full “Delete” / “Delete permanently” labels in roomy contexts: `TableSelectBar`, page danger zones, and confirm dialogs.

Chosen control shape for card Delete (matches existing table pattern and `size="sm"` Edit height `h-8`):

```tsx
<Button
  size="icon-sm"
  variant="outline"
  className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
  aria-label={`Delete ${g.name}`}
  title="Delete"
  onClick={...}
>
  <Trash2 />
</Button>
```

Action row hardening on the card:

```tsx
<div className="flex min-w-0 flex-wrap items-center gap-2">
```

## Code change

1. Update [`admin/src/pages/admin/groups.tsx`](admin/src/pages/admin/groups.tsx) card footer (~lines 273–295): remove the `Delete` text node; switch to `size="icon-sm"` + `aria-label` / `title`; add `min-w-0 flex-wrap` on the action row.
2. Quick audit: no other card footers use labeled `<Trash2 /> Delete` (confirmed — only Groups). Leave table bulk “Delete” and “Delete permanently” alone.

## Project rule (layout convention)

Add [`.cursor/rules/compact-destructive-actions.mdc`](.cursor/rules/compact-destructive-actions.mdc) with `globs: "{student,admin}/**/*.{tsx,jsx}"`:

- Constrained layouts (card footers, bento cells, narrow flex action rows next to another labeled button): Delete/Trash must be **icon-only** with `aria-label` (and `title` optional).
- Prefer `size="icon-sm"` beside `size="sm"` siblings, or `size="icon"` / `icon-xs` where that pattern already exists.
- Action rows: `min-w-0`, allow `flex-wrap`, `shrink-0` on icon buttons — content must not overflow the card.
- Allowed labeled Delete: selection bars, dedicated danger blocks, dialog confirm buttons.
- Include BAD (Groups-style labeled pair) vs GOOD (icon-only trash) examples.

No shared package / cross-app component (standalone apps rule). No CSS global hack — convention is Tailwind size + Cursor rule so agents apply it consistently.

## Validation

- Run root `npm run check` after the edit.
- Append [`deploy/CHANGES.md`](deploy/CHANGES.md) for admin rebuild (frontend-only).
