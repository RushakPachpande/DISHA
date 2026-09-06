---
name: Dark Theme Revamp
overview: Revamp dark mode for admin and student by keeping light-theme brand accent hexes unchanged, adapting only surfaces/text/borders for a calm professional dark chrome, and removing component overrides that dim semantic colors (especially destructive buttons).
todos:
  - id: retune-dark-tokens
    content: "Retune .dark tokens in admin + student index.css: lock brand hexes to light; fix chrome hierarchy (muted/card/border/shadows/hero washes)"
    status: completed
  - id: fix-destructive-dimming
    content: Remove dark:bg-destructive/60 (and similar brand-dimming) from admin + student button-variants
    status: completed
  - id: surface-overrides-pass
    content: "Review remaining dark: classes; keep surface/contrast aids only; ensure rank-highlights and shells stay readable"
    status: completed
  - id: visual-a11y-check
    content: Spot-check key admin/student pages in dark mode for contrast, consistency, responsiveness
    status: completed
  - id: deploy-changes
    content: Add newest-first deploy/CHANGES.md entry for admin + student rebuild
    status: completed
isProject: false
---

# Dark Theme Revamp (Admin + Student)

## Problem

Dark mode currently **recolors brand/semantic accents** and **dims some components**:

1. In [admin/src/index.css](admin/src/index.css) and [student/src/index.css](student/src/index.css), `.dark` overrides brand tokens (e.g. `--primary` `#0e75b9` → `#3a9ad4`, `--destructive` `#dc2626` → `#f87171`, brighter success/warning/info, recolored gradients).
2. Destructive buttons use `dark:bg-destructive/60` in [admin/src/components/ui/button-variants.ts](admin/src/components/ui/button-variants.ts) and [student/src/components/ui/button-variants.ts](student/src/components/ui/button-variants.ts) — the delete button looks washed out vs light.
3. Soft surface tokens like `--muted` (`#121f2a`) sit **darker than** `--background` (`#152433`), which creates muddy “holes” and uneven depth.

Light theme (`:root`) stays untouched.

## Design principles (locked)

| Layer | Dark mode rule |
|-------|----------------|
| Brand solids | Same hex as light: `--primary` `#0e75b9`, `--destructive` `#dc2626`, `--brand-green` `#66ab45`, `--warning` `#d97706`, `--success` `#16a34a`, `--info` `#2563eb`, medal / deep brand accents, `--gradient-brand` using light brand stops |
| Foregrounds on solids | Keep light values (`--primary-foreground`, `--destructive-foreground` `#ffffff`, etc.) so solid buttons/badges match light |
| Chrome only | Adapt `--background`, `--card`, `--popover`, `--muted`, `--border`, `--input`, sidebar surfaces, shadows, body/hero washes |
| Soft tint tokens | `--secondary`, `--accent`, `--warning-muted` = low-chroma mixes of brand into dark surfaces (not neon text, not light pastels) |
| Components | Never dim brand fills with `dark:bg-*/60` on solid variants; surface-only `dark:` tweaks (inputs, outline) OK |

Aligned with Material/Apple dark-theme practice: raise surfaces for hierarchy, keep semantic accent identity, avoid pure black and high-glow pastels.

```mermaid
flowchart LR
  lightBrand[Light brand hexes]
  darkChrome[Dark chrome tokens]
  components[Shared UI components]
  lightBrand --> components
  darkChrome --> components
  components --> portals[Admin and Student portals]
```

## Implementation

### 1. Retune `.dark` CSS variables (both apps)

Update `.dark { ... }` in:

- [admin/src/index.css](admin/src/index.css) (includes sidebar tokens)
- [student/src/index.css](student/src/index.css) (same chrome/brand philosophy; no sidebar block)

**Keep identical to `:root` (brand):**  
`--primary`, `--primary-foreground`, `--ring`, `--destructive`, `--destructive-foreground`, `--brand-green`, `--brand-green-foreground`, `--warning`, `--warning-foreground`, `--success`, `--info`, medal colors, `--deep-blue` / `--deep-green` / `--tech-navy` as used for brand panels, `--gradient-brand` / `--gradient-success` brand stops.

**Adapt for dark chrome (professional mid-slate, not pure black):** keep the existing cool navy family but fix hierarchy, e.g.:

- Page: ~`#152433` background
- Raised: card/popover/sidebar ~`#1b2c3a`–`#1e3142`
- Muted: **equal or slightly elevated** vs background (not darker) — e.g. tinted slate ~`#1a2b3a`
- Borders/inputs: soft ~`#2a3f4e` (unchanged family is fine)
- Foreground / muted-foreground: keep high readability (~`#e8f1f8` / ~`#8aa0b5` or slight tweak for WCAG AA on cards)
- Soft secondary/accent: dark green-tinted surfaces + readable green text derived from brand green (not `#9fdb8a` neon unless contrast forces a small lift on text-only tokens)
- Warning muted: keep dark amber surface + readable amber text (already pattern)
- Shadows: keep soft blue-tinted elevation; modal can stay darker for focus

Also align dark body gradient / `.dark .hero-mesh` to use **light brand hexes** only at low opacity (remove `#3a9ad4` wash). Leave `.hero-mesh-dark` (always-navy brand stage) as-is.

Scrollbar: keep brand-green identity; only track mix against dark surfaces.

### 2. Stop dimming semantic / brand components

In both apps’ `button-variants.ts`:

- Destructive: remove `dark:bg-destructive/60`; keep full `bg-destructive` + `hover:bg-destructive/90`; keep white / `destructive-foreground` text; optional keep stronger focus ring in dark without changing fill.
- Leave outline/ghost `dark:` surface opacity tweaks (they are chrome, not brand solids).
- Default / success / warning variants already use tokens — once tokens match light brand, they stay consistent without extra `dark:` fills.

Mirror any identical destructive dimming if found elsewhere (unlikely beyond buttons).

### 3. Preserve intentional dark surface adaptations (non-brand fills)

Do **not** force light cream/amber panel fills into dark mode. Keep existing patterns that only adapt **surfaces/text for contrast**:

- [admin/src/components/rank-highlights.tsx](admin/src/components/rank-highlights.tsx) / [student/src/components/rank-highlights.tsx](student/src/components/rank-highlights.tsx) — dark card backgrounds + readable titles; keep orange border accent.
- Amber utility text (`dark:text-amber-400`) and soft `bg-primary/10` nav actives — OK as contrast aids once `--primary` is brand blue again.
- Input `dark:bg-input/30` — surface only; leave unless it looks muddy after token retune.

No layout, routing, or feature changes.

### 4. Consistency + accessibility pass

- Keep admin/student dark chrome in sync (duplicate tokens per standalone-apps rule; no shared package).
- Spot-check contrast: body text, muted labels, borders, focus rings, destructive/primary/success buttons on dark cards.
- Confirm theme toggle + persistence still work via existing [admin/src/lib/theme.tsx](admin/src/lib/theme.tsx) / [student/src/lib/theme.tsx](student/src/lib/theme.tsx) (no provider rewrite).
- Visual check representative pages (dashboard, quiz detail, forms with Delete, tables, student shell, leaderboard/rank highlights) at ~375 / ~768 / ~1280 using existing responsive-testing approach — theme only, no redesign.

### 5. Deploy note

Frontend-only CSS/UI class changes → add a newest-first entry at the top of [deploy/CHANGES.md](deploy/CHANGES.md): rebuild/redeploy **admin** and **student** static assets; no API/migration/env.

## Out of scope

- Light theme token or layout changes
- New features, components, or theme systems
- Changing brand logo assets or inventing a new palette
- Cross-app shared packages

## Skills in use

- **ui-styling** / **design-system**: CSS variable theming, shadcn dark class strategy
- **brand**: preserve Induction blue/green brand hexes
- **responsive-testing**: viewport spot-check after token work
- **frontend-design**: calm professional dark chrome, not glow/neon
