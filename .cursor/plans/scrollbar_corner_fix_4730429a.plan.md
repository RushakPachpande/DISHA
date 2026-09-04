---
name: Scrollbar corner fix
overview: Centralize a small global CSS refactor in both apps’ `index.css` so custom scrollbars keep the existing green thumb theme while stopping opaque tracks from painting square corners inside rounded overflow containers—no per-component wrappers or JS scrollbars.
todos:
  - id: update-admin-css
    content: Refactor scrollbar block in admin/src/index.css (transparent track, inset, Firefox transparent track)
    status: completed
  - id: update-student-css
    content: Apply the same scrollbar refactor in student/src/index.css
    status: completed
  - id: deploy-changelog
    content: Append deploy/CHANGES.md entry for admin + student rebuild
    status: completed
  - id: visual-validate
    content: Spot-check rounded/non-rounded/nested scroll scenarios and light/dark + scrollbar-none
    status: completed
isProject: false
---

# Refactor custom scrollbar styling (rounded corners)

## Findings

**Where styles live (duplicated, identical theme):**
- [admin/src/index.css](admin/src/index.css) (lines ~115–119 light, ~179–183 dark, ~216–268 rules)
- [student/src/index.css](student/src/index.css) (same structure)

**Current architecture:**
- Theme tokens: `--scrollbar-size`, `--scrollbar-track`, `--scrollbar-thumb`, `--scrollbar-thumb-hover`, `--scrollbar-thumb-active`
- Firefox: `scrollbar-width: thin` + `scrollbar-color: thumb track` on `*`
- Chromium: `*::-webkit-scrollbar`, `-track`, `-thumb` (+ hover/active), `-corner`
- Utility: `.scrollbar-none` (and tabs also use `[&::-webkit-scrollbar]:hidden`)
- No `ScrollArea` component; no other scrollbar CSS outside these files

**Representative rounded + scroll usages (many; same pattern):**
- Tables: `overflow-x-auto rounded-lg border` (leaderboards, colleges, attendance, etc.)
- Modals: `DialogContent` with `rounded-xl` + caller `overflow-y-auto` (e.g. leaderboards)
- Panels: `max-h-* overflow-auto rounded-md border` (activity-detail, reflection-detail)
- Sidebar/main: layout `overflow-y-auto` (usually not the rounded problem)
- Hiding scrollbars intentionally: tabs, some report panels via `scrollbar-none`

## Root cause

The ugly corners are **not** primarily the thumb (already `border-radius: 999px` + inset transparent border). They come from the **opaque track** (`background: var(--scrollbar-track)`) painting a full rectangular gutter strip. On elements that combine `border-radius` with `overflow: auto|scroll|…`, that strip occupies the corner regions of the scrollport, so the rounded shell looks square/broken where the track meets the curve. Firefox’s `scrollbar-color` with a non-transparent track has the same class of issue (no track-margin API).

```mermaid
flowchart LR
  roundedShell["Rounded overflow container"]
  opaqueTrack["Opaque scrollbar track"]
  cornerArtifact["Square corner artifact"]
  roundedShell --> opaqueTrack --> cornerArtifact
```

## Chosen approach (global CSS only)

**Transparent track + Chromium track end-insets; preserve thumb theme.**

This is the smallest centralized fix that:
- Keeps size, thumb gradient, hover glow, active color, and light/dark tokens
- Avoids wrapper markup across dozens of `overflow-*-auto rounded-*` call sites
- Keeps native scrolling / a11y
- Needs no JS scrollbar library

**Concrete CSS changes** (apply identically in both `index.css` files):

1. Add `--scrollbar-track-inset: 4px` next to existing scrollbar tokens (light + dark can share the same value).
2. Firefox:
   - `scrollbar-color: var(--scrollbar-thumb) transparent;`
3. WebKit track:
   - `background: transparent;`
   - `margin-block` / `margin-inline`: `var(--scrollbar-track-inset)` (or shorthand `margin: var(--scrollbar-track-inset)`) so the gutter/thumb stay clear of corner arcs on both axes
   - Keep `border-radius: 999px` on thumb; track radius becomes optional/harmless with transparent fill
4. Leave thumb rules, size, corner (`transparent`), and `.scrollbar-none` unchanged.
5. Keep `--scrollbar-track` variables in theme for continuity / possible future use, but stop painting them as an opaque gutter (avoids the corner bug). Do **not** redesign colors.

No component JSX changes unless a visual check finds a one-off that depended on the opaque track for contrast (unlikely; none found that style tracks locally).

## Out of scope / explicitly avoided

- Per-card scrollbar overrides
- Outer `overflow-hidden` + inner scroll wrappers everywhere
- Custom scrollbar libraries
- Changing unrelated layout/UI styles
- Touching `data-grid.css` (no scrollbar rules there)

## Validation (after implementation)

Spot-check in admin and/or student (reuse existing dev servers on 5173/5174 if already up):

| Scenario | Example target |
|---|---|
| Rounded + vertical | Dialog with `overflow-y-auto` + `rounded-xl` |
| Rounded + horizontal | `overflow-x-auto rounded-lg border` table wrappers |
| Modal internal scroll | Leaderboard / mentor dialogs |
| Sidebar / main scroll | Admin layout `main` |
| Dropdown / popover | Select content (`overflow-hidden rounded-lg` — confirm no regression) |
| Non-rounded scroll | Admin main content area |
| Nested scroll | Dialog containing a rounded `overflow-x-auto` table |
| Both axes | Rare; any `overflow-auto` with wide+tall content |
| Themes | Toggle light/dark — thumb colors still theme-aware |
| Hidden scrollbars | Tabs / `scrollbar-none` still hide |

## Deploy note

Append [deploy/CHANGES.md](deploy/CHANGES.md): rebuild + re-serve **admin** and **student** static assets (CSS-only; no API/env/migration).

## Summary to deliver after coding

- Cause: opaque global track in rounded overflow containers  
- Change: transparent track + inset margins; Firefox transparent track color  
- Why it works: nothing paints a rectangular tint into corner arcs; thumb theme unchanged  
- Files: `admin/src/index.css`, `student/src/index.css`, `deploy/CHANGES.md`  
- Tradeoff: Chromium can inset the track; Firefox has no track-margin API, so transparent track is the Firefox mitigation (slightly less track tint than before)  
