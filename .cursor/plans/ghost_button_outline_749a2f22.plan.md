---
name: Ghost Button Outline
overview: Add a visible border to the shared `ghost` Button variant in both admin and student apps so every `variant="ghost"` control (including Reset) has an outline.
todos:
  - id: ghost-admin
    content: Add border styles to ghost variant in admin/src/components/ui/button.tsx
    status: completed
  - id: ghost-student
    content: Add matching border styles to ghost variant in student/src/components/ui/button.tsx
    status: completed
  - id: ghost-deploy-note
    content: Append deploy/CHANGES.md for admin + student rebuild
    status: completed
isProject: false
---

# Ghost Button Outline (All Apps)

## Scope

Update the **`ghost`** variant on the shared Button primitive in both Induction frontends (apps are independent; no shared package):

- [`admin/src/components/ui/button.tsx`](admin/src/components/ui/button.tsx)
- [`student/src/components/ui/button.tsx`](student/src/components/ui/button.tsx)

No per-page call-site changes. Every `variant="ghost"` usage picks up the border automatically (text actions, icon buttons, sidebar triggers, etc.).

## Style change

Current ghost (both apps):

```ts
ghost: "hover:bg-accent hover:text-accent-foreground hover:translate-y-0 dark:hover:bg-accent/50",
```

Replace with a bordered ghost that stays transparent by default (distinct from solid `outline`, which uses `bg-background` / dark input fill):

```ts
ghost:
  "border border-input bg-transparent shadow-xs hover:bg-accent hover:text-accent-foreground hover:translate-y-0 dark:border-input dark:hover:bg-accent/50",
```

Keep existing hover / translate behavior. Align border token with the existing `outline` variant (`border-input`).

## Deploy note

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): rebuild + re-serve **admin** and **student** static builds (no API/env/migration).

## Out of scope

- Changing call sites from `ghost` to `outline`
- Other variants (`link`, `secondary`, etc.)
- LevelUP / `reference-apps`
