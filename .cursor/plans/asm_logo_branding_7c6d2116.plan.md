---
name: ASM logo branding
overview: Replace the text “ASM” squares with the official ASM logo in both independent frontends, using a compact header mark and a larger centered hero on auth/onboarding so the logo stays readable on phones without breaking chrome.
todos:
  - id: copy-assets
    content: Copy ASM logo into student and admin src/assets plus public favicon/apple-touch files; update both index.html
    status: completed
  - id: brand-components
    content: Rewrite student and admin BrandMark with header/hero variants, rounded-md logo, truncate
    status: completed
  - id: apply-surfaces
    content: "Switch all BrandMark call sites: hero on auth/onboarding, header on shells; brand admin sheet"
    status: completed
  - id: mobile-chrome
    content: "Student: icon logout, safe-area nav. Admin: sheet logout, hamburger size. Optional branded loading fallbacks"
    status: completed
isProject: false
---

# ASM logo branding (mobile-first)

Both apps currently use a navy letter square in [`student/src/components/brand.tsx`](student/src/components/brand.tsx) and [`admin/src/components/brand.tsx`](admin/src/components/brand.tsx). There is no `public/` folder, no favicon, and no image assets. Apps stay independent: the logo file is copied into **each** app (no shared package).

Source file: the attached `ASM-Logo-WhiteBG.png` (vertical lockup: emblem + “Since 1983” + **ASM** + tagline, white background).

## Sizing strategy

The mark is a detailed square/portrait lockup. A 40px header icon would make it unreadable; a full-width splash would break the phone column. Use two variants of the same `BrandMark`:

- **Hero** (login / register / onboarding / admin login): centered stack. Logo `h-24` (96px) on phones, `sm:h-28` (112px). Product title + subtitle under it. Large enough that **ASM** is clearly visible; small enough to leave room for the form card in `max-w-md`.
- **Header** (student top bar, admin sidebar, admin mobile bar, admin sheet): horizontal row. Logo `h-11` (44px) on phones, `sm:h-12` (48px) in the admin sidebar. Product name beside it; long subtitles `truncate` with `min-w-0`.

Logo treatment everywhere:

- `object-contain`, `shrink-0`, `w-auto`
- **Minimal radius:** `rounded-md` (6px) — not sharp, not a pill/`rounded-xl`
- Hairline `ring-1 ring-border` so the radius is visible on the white PNG against `bg-card`
- `alt="Audyogik Shikshan Mandal"`

```mermaid
flowchart LR
  png[ASM-Logo-WhiteBG.png]
  studentAssets[student/src/assets]
  adminAssets[admin/src/assets]
  studentPublic[student/public]
  adminPublic[admin/public]
  brandS[student BrandMark]
  brandA[admin BrandMark]
  png --> studentAssets --> brandS
  png --> adminAssets --> brandA
  png --> studentPublic
  png --> adminPublic
```

## 1. Assets (duplicate per app)

Copy the attached PNG to:

- [`student/src/assets/asm-logo.png`](student/src/assets/asm-logo.png) — imported by BrandMark
- [`admin/src/assets/asm-logo.png`](admin/src/assets/asm-logo.png) — imported by BrandMark
- [`student/public/favicon.png`](student/public/favicon.png) and [`admin/public/favicon.png`](admin/public/favicon.png)
- Same file as `apple-touch-icon.png` in each `public/`

Update [`student/index.html`](student/index.html) and [`admin/index.html`](admin/index.html):

- `<link rel="icon" type="image/png" href="/favicon.png" />`
- `<link rel="apple-touch-icon" href="/apple-touch-icon.png" />`
- `<meta name="theme-color" content="#0f4c81" />`
- `viewport-fit=cover` so later safe-area padding works on notched phones

Keep existing titles: `ASM PGDM Induction` / `ASM Induction Admin`.

## 2. BrandMark components

Rewrite each app’s `brand.tsx` (duplicate, different titles):

- Student title: **PGDM Induction**
- Admin title: **Induction Admin**
- Props: `{ subtitle?: string; variant?: 'header' | 'hero' }` (default `header`)

Hero: `flex flex-col items-center text-center`. Header: `flex min-w-0 items-center gap-2.5` with truncated text.

Import: `import logo from '@/assets/asm-logo.png'`.

## 3. Apply on every branded surface

**Student — hero** on:

- [`student/src/pages/login.tsx`](student/src/pages/login.tsx)
- [`student/src/pages/register.tsx`](student/src/pages/register.tsx)
- [`student/src/pages/profile-setup.tsx`](student/src/pages/profile-setup.tsx)
- [`student/src/pages/chairman.tsx`](student/src/pages/chairman.tsx)
- [`student/src/pages/group-select.tsx`](student/src/pages/group-select.tsx)

**Student — header** in [`student/src/components/student-shell.tsx`](student/src/components/student-shell.tsx): drop the name subtitle (Home already greets by name) so the 44px logo + title + logout fit a ~375px bar.

**Admin — hero** on [`admin/src/pages/admin-login.tsx`](admin/src/pages/admin-login.tsx).

**Admin — header** in [`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx): desktop sidebar, mobile top bar, and the mobile sheet header (replace generic “Menu”).

Optional small polish: loading fallbacks in student `App.tsx` / guards and admin layout “Loading…” can show the compact logo so first paint is branded.

## 4. Chrome / mobile polish (only what branding would break)

Scoped to layout chrome, not a full page-by-page responsive rewrite.

**Student shell**

- `shrink-0` on the logo; `min-w-0` + `truncate` on the title
- Logout as `size="icon"` ghost button with `LogOut` (44px target) instead of a text button that crowds the logo
- Bottom nav: `pb-[max(0.75rem,env(safe-area-inset-bottom))]`; increase main `pb-*` to match so content clears the home indicator
- Tab tap targets stay full-width; keep labels as they are

**Admin layout**

- Mobile sheet: `BrandMark` + user name in the header; **Logout** at the bottom (today logout exists only on desktop)
- Hamburger: `size-5` icon inside the existing icon button
- Sidebar brand stays one row so the 256px rail does not grow

**Auth columns** already `max-w-md` + `p-4`; hero centering is the only layout change.

## Out of scope

- No shared `packages/` logo module
- No cropping/redrawing the official lockup into a separate icon
- No restyle of inner pages (quizzes tables, attendance QR rows, etc.) beyond chrome above
