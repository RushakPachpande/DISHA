---
name: Theme revamp UI
overview: Restyle both independent apps around sampled ASM logo colors (brighter blue + lime green), a stacked large-logo header, CSS-only micro-motion, and typed confirm/warning/danger dialogs — without adding a shared package or a heavy animation library.
todos:
  - id: tokens-fonts
    content: Sample logo hexes; update both index.css + theme-color + Plus Jakarta Sans; add warning tokens and mesh/motion keyframes
    status: completed
  - id: brandmark-chrome
    content: Stack BrandMark (large logo, title below) and restyle student shell + admin sidebar/mobile/sheet
    status: completed
  - id: primitives
    content: Restyle button/card/input/badge/dialog/sheet/tabs; add warning button + tokenized warning badge; Toaster tokens
    status: completed
  - id: dialogs
    content: Add student alert-dialog + ConfirmDialog (warning/destructive); extend admin ConfirmDialog; Alert + PasswordRequirements
    status: completed
  - id: wire-confirms
    content: Wire logout, password reset, quiz submit, QR deactivate, re-attempt; restyle group-lock dialog
    status: completed
  - id: verify
    content: tsc --noEmit in student and admin; no leftover listeners on 3000/5173/5174
    status: completed
isProject: false
---

# Theme, branding, and confirmations revamp

Both [student/](student/) and [admin/](admin/) stay independent. Tokens, `BrandMark`, primitives, and dialog helpers are **duplicated**, not extracted. No Framer Motion; motion is CSS-only so the bundle stays small.

Current look is a generic shadcn “navy + sage” skin. The logo is a **bright medium blue + lime/leaf green** on white — those greens barely appear (`--brand-green` is only on success badges). Header chrome uses a **44–48px** lockup in a horizontal row, so ASM is unreadable.

```mermaid
flowchart TB
  logo[ASM logo PNG]
  tokens[index.css tokens]
  brand[BrandMark stacked]
  primitives[Button Card Dialog Alert]
  chrome[Shell sidebar auth]
  dialogs[ConfirmDialog variants]
  logo --> tokens
  tokens --> brand
  tokens --> primitives
  primitives --> chrome
  primitives --> dialogs
  brand --> chrome
```

## 1. Sample logo colors and replace tokens

Sample [student/src/assets/asm-logo.png](student/src/assets/asm-logo.png) (same file in admin) for the actual blue (ASM letters / globe) and lime (gear / **S**). Write the hexes into **both** [student/src/index.css](student/src/index.css) and [admin/src/index.css](admin/src/index.css) (today they are identical).

Replace the muted institutional set:

- `--primary` / `--ring` `#0f4c81` → sampled **ASM blue**
- `--brand-green` `#1f7a5c` → sampled **logo lime** (used as a first-class accent, not a one-off)
- `--secondary` / `--accent` → light green washes derived from that lime
- Keep light surfaces (`#fff` cards, cool page wash) per PRD §23
- Add **warning** tokens (amber) so badges/dialogs stop using raw `bg-amber-100`
- Keep **destructive** red; tune so it sits next to blue/green, not as the default accent
- Map `--color-warning` and `--color-brand-green` in `@theme` so utilities exist (`bg-warning`, `text-brand-green`, `ring-brand-green`)

**Green usage (today almost missing):** focus rings or a 3px green header hairline, success badges, live/present states, selected quiz option, active student tab indicator, secondary buttons, “positive” confirm icons. Primary CTAs stay **blue**.

**Type:** switch `--font-sans` to **Plus Jakarta Sans** (or Outfit) via `index.html` + `font-display: swap`. More tech than Segoe, still institutional.

**Optimize:** one `:root` change restyles ~95% of UI. No page-by-page hex. No extra CSS files. `theme-color` in both `index.html` files updated to the new primary.

## 2. BrandMark: large logo, title below

Rewrite [student/src/components/brand.tsx](student/src/components/brand.tsx) and [admin/src/components/brand.tsx](admin/src/components/brand.tsx). **Both variants become a vertical stack** (logo → product title → optional subtitle). Drop the horizontal “tiny logo + text beside” header.

| Variant | Logo height | Where |
|---|---|---|
| `hero` | ~128px (`h-32`), `sm:h-36` | Login / register / onboarding / admin login |
| `header` | ~72–80px (`h-[4.5rem]` / `h-20`) | Student top bar, admin sidebar, admin sheet, admin mobile bar |
| Loading | `header` | Existing `BrandLoading` |

Titles stay **PGDM Induction** / **Induction Admin**. Keep `object-contain`, `rounded-md`, `alt="Audyogik Shikshan Mandal"`. Remove the hairline ring if the new surface contrast makes it look like a stamp.

**Student shell** ([student/src/components/student-shell.tsx](student/src/components/student-shell.tsx)): header becomes a **taller brand block** — stacked mark centered (or left-aligned in the column), logout icon pinned top-right. Accept the extra chrome height so the lockup is identifiable on a phone.

**Admin layout** ([admin/src/pages/admin/layout.tsx](admin/src/pages/admin/layout.tsx)): sidebar brand is a **centered stack** (logo, title, admin name). Mobile bar: same stack + hamburger. Sidebar can stay `w-64`; if the 80px mark feels cramped, bump to `w-72` only.

## 3. Techy surfaces + micro-motion (CSS only)

Add a small motion + surface layer in each `index.css` (keyframes + utilities). Do **not** add `framer-motion` or Magic UI.

- **Auth / app background:** faint CSS grid or dotted mesh (`background-image` on `body` or a `.app-mesh` wrapper) in blue/green at ~4–6% opacity — techy without neon
- **Buttons:** `transition-[transform,box-shadow,background-color,opacity]`; `active:scale-[0.98]`; primary gets a soft blue shadow; add optional `warning` variant; destructive already exists
- **Cards:** slightly stronger radius/shadow; `hover:border-primary/20 hover:shadow-md` on interactive cards only
- **Inputs:** focus ring uses brand (blue + thin green), `aria-invalid` uses destructive
- **Dialog / AlertDialog / Sheet:** fade + short zoom (`@keyframes` ~150–200ms). Overlay `bg-foreground/40` instead of `bg-black/40`
- **Nav:** student active tab = primary + **green underline / dot**; admin active item keeps filled blue pill, add a 2px green leading bar
- **Tables:** keep existing hover; no layout-thrashing animations

Touch primitives in both apps: `button`, `card`, `input`, `badge`, `dialog`, `alert-dialog` (admin; add to student), `sheet`, `tabs`, `table`. Unused copies (`dropdown-menu`, `separator`) get the same token/radius pass so they do not drift.

Toaster: drop or override `richColors` so success/error follow `--brand-green` / `--destructive`.

## 4. Confirm / warning / danger dialogs

**Student is missing** `alert-dialog` + `ConfirmDialog`. Add shadcn `alert-dialog` in student, then duplicate a shared-pattern `confirm-dialog.tsx` (same API as admin, plus a **warning** variant).

Extend [admin/src/components/confirm-dialog.tsx](admin/src/components/confirm-dialog.tsx):

- `variant?: 'default' | 'warning' | 'destructive'`
- Icon + tinted header strip (blue / amber / red)
- Warning confirm button uses the new `warning` button variant; destructive stays red

Add a small **Alert** (shadcn `alert` in both apps) for inline issues (validation, “all groups full”, password mismatch).

**Password requirements (no API complexity change):** server rule stays `z.string().min(8)` in [api/src/modules/auth/routes.ts](api/src/modules/auth/routes.ts) and [adminPatchSchema](api/src/modules/students/routes.ts). Duplicate a tiny `PasswordRequirements` helper in each app: live checklist (length ≥ 8, passwords match when confirm exists). Use it on:

- Student [register.tsx](student/src/pages/register.tsx)
- Admin student edit “Reset password” field ([students.tsx](admin/src/pages/admin/students.tsx))

If the admin typed a new password, **Save** first opens a **warning** ConfirmDialog: new password must meet the 8-char rule; student will be signed out of existing sessions (`sessionVersion++`). Blank password = no extra dialog.

**Confirm where it is actually consequential** (not every toggle):

| Action | App | Variant |
|---|---|---|
| Logout | student shell + admin layout | warning |
| Password reset (when field filled) | admin students | warning |
| Group lock (existing Dialog) | student group-select | warning restyle |
| Quiz submit | student quiz-take | warning |
| QR session deactivate | admin attendance-qr | warning |
| Grant re-attempt (invalidates prior score) | admin reattempt | warning |
| Existing deactivate / delete mapping | admin (already ConfirmDialog) | keep destructive; restyle |

**Do not** confirm activate, settings save, catalog on/off, or quiz publish — too noisy.

## 5. Page-level polish (light)

Most pages pick up tokens automatically. Targeted markup only where chrome or dialogs change:

- Auth pages: mesh background + larger hero BrandMark
- Student home / quiz list: success badges use `brand-green`; live states more visible
- Group-select + quiz-take: swap/add ConfirmDialog
- Admin students: password helper + reset confirm
- Admin layout + student shell: stacked brand + logout confirm

No quiz-editor rewrite, no dark mode, no shared `packages/`.

## 6. Verify

- `npx tsc --noEmit` in `student/` and `admin/`
- No persistent dev servers; do not occupy 3000 / 5173 / 5174
- Visual check: header lockup readable, green visible on nav/success/focus, dialogs tinted correctly, register/reset show the 8-character rule
