---
name: Brand gradient theme
overview: Revamp student and admin themes around the ASM logo blue (#0E75B9) and green (#66AB45), using a light blue–green page wash in both light and dark mode instead of the current hard navy look.
todos:
  - id: tokens-css
    content: Update :root and .dark tokens plus body/hero-mesh washes in student/src/index.css and admin/src/index.css
    status: completed
  - id: theme-meta
    content: "Set theme-color in both index.html files to logo blue #0E75B9"
    status: completed
  - id: deploy-log
    content: Append student + admin rebuild steps to deploy/CHANGES.md
    status: completed
isProject: false
---

# Soft blue–green brand theme

Apply the same token and surface update independently in [student/src/index.css](student/src/index.css) and [admin/src/index.css](admin/src/index.css). No shared package. Components keep semantic classes (`bg-background`, `bg-primary`, `text-brand-green`); almost no TSX rewrites.

Logo source colors from [logo/ASM Logo-01.svg](logo/ASM%20Logo-01.svg): **blue `#0E75B9`**, **green `#66AB45`**.

## Direction

Keep UI cards, text, and buttons readable. Put the brand gradient in the **page atmosphere** (body + hero mesh), not as loud saturated fills.

```mermaid
flowchart LR
  logoBlue["#0E75B9"]
  logoGreen["#66AB45"]
  lightWash["Light: pale blue to mint wash"]
  darkWash["Dark: lifted slate with soft blue and green glows"]
  logoBlue --> lightWash
  logoGreen --> lightWash
  logoBlue --> darkWash
  logoGreen --> darkWash
```

- **Light:** pale sky → mint, low opacity (about 8–14%). Cards stay white.
- **Dark:** still a night theme, but lifted off `#07111F`. Soft blue glow top-left, soft green glow bottom-right. No neon, no pitch navy.

## Token updates (both `:root` and `.dark`)

Align brand tokens to the logo, and change `--gradient-brand` from blue→navy to blue→green:

- `--primary` / `--ring`: `#0E75B9` (light), a slightly lighter `#3A9AD4` (dark)
- `--brand-green`: `#66AB45`
- `--gradient-brand`: `linear-gradient(135deg, #0E75B9, #66AB45)` in light; a softer cyan-to-sage mix in dark
- `--background`: light `#F3F8FC`; dark **lifted** `#152433` (not `#07111F`)
- `--card` / `--sidebar`: white in light; a step above the page in dark (`#1B2C3A`) so content still floats
- `--muted` / `--accent` / `--secondary`: faint blue and green tints instead of gray or forest-green blocks
- `--border`: cooler, lighter edges so the wash shows through
- `--shadow-card`: blue-tinted in light (`rgba(14, 117, 185, 0.08)`), softer in dark

Leave warning, destructive, medals, and `--tech-navy` as-is. QR camera frames still need a true dark canvas.

## Page wash (replace the dotted grid)

Current `body` uses a 22px dotted grid plus a green strip. Replace with a fixed, subtle atmosphere:

**Light**

- Base: `--background`
- Ellipse at ~8% / 0%: logo blue ~12%
- Ellipse at ~100% / 100%: logo green ~10%
- Soft `160deg` linear from pale blue to pale mint

**Dark**

- Same geometry, slightly higher mix (~16% blue, ~12% green) on `#152433` → `#163024`
- No dotted grid (it reads hard)

`html` and `body` both get `min-height: 100%` / `min-height: 100dvh` so the wash covers auth and admin layouts.

## Hero mesh

Soften [`.hero-mesh`](admin/src/index.css) the same way (blue blob + green blob, lower mix). Dark variant uses the lifted slate, not `#07111F`.

Keep `.hero-mesh-dark` for present-mode QR (`attendance-qr`) so the stage stays contrasty for scanning. Only reduce blob intensity a little so it matches the new palette.

## Small follow-through

- [student/index.html](student/index.html) and [admin/index.html](admin/index.html): `theme-color` → `#0E75B9`
- Admin login brand column already uses `bg-background`; it will pick up the wash with no layout change
- [deploy/CHANGES.md](deploy/CHANGES.md): student + admin rebuild (CSS-only, no API/migration)

## Out of scope

- No component restyle, no new UI library, no font change
- No change to `--tech-navy` QR surfaces
- Duplicate the CSS in both apps; do not extract a shared theme package
