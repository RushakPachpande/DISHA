---
name: Fix Drive mobile embed
overview: Make Drive/OneDrive (and YouTube fallback) embeds visible on mobile portrait by using a taller viewport-based frame, stopping vertical clipping, adjusting the player shell layout, and adding an open-in-browser fallback when the iframe still fails.
todos:
  - id: embed-frame
    content: Taller mobile Drive/OneDrive iframe frame + Open video fallback on chairman page
    status: completed
  - id: shell-space
    content: "AuthShell player: top-align on mobile; compact BrandMark on chairman page"
    status: completed
isProject: false
---

# Fix Drive/link embeds on mobile portrait

## Cause

Drive and OneDrive are **not** in [`ChairmanPlayer`](student/src/components/chairman-player.tsx). They render as a bare iframe in [`student/src/pages/chairman.tsx`](student/src/pages/chairman.tsx):

```129:136:student/src/pages/chairman.tsx
<div className="aspect-video overflow-hidden rounded-xl bg-tech-navy">
  <iframe className="h-full w-full" src={...} ... />
</div>
```

On a phone in portrait, `aspect-video` is ~200px tall. Google Drive’s `/preview` chrome (toolbar + play button + letterboxing) needs more height, so the actual video is clipped by `overflow-hidden`. [`AuthShell`](student/src/components/auth-shell.tsx) also uses `justify-center` plus a hero brand, which squeezes the card further on short viewports.

Uploaded/direct files use the custom player and are out of scope unless the same shell tweaks help them.

## Changes

### 1. Embed frame ([`student/src/pages/chairman.tsx`](student/src/pages/chairman.tsx))

Replace the Drive/OneDrive/YouTube-fallback block with a mobile-aware container:

- **Portrait / small screens:** fixed usable height, e.g. `h-[min(70dvh,560px)] w-full` (not `aspect-video`)
- **`md+` / landscape:** keep `md:aspect-video md:h-auto`
- Drop `overflow-hidden` on the iframe wrapper (use `rounded-xl` + `overflow-clip` only if needed for corners without eating content; prefer no vertical clip)
- Iframe: full size, `allowFullScreen`, keep current `allow=...`, add `referrerPolicy="strict-origin-when-cross-origin"`
- Under the frame, show a text link **Open video** pointing at the same embed/source URL (`target="_blank" rel="noopener noreferrer"`) so students can watch in Drive/browser if the iframe stays blank (permissions / iOS quirks)

### 2. Player shell space ([`student/src/components/auth-shell.tsx`](student/src/components/auth-shell.tsx))

When `player` is set:

- Use `justify-start` (or `sm:justify-center`) instead of always centering, so the video sits near the top on phones
- Slightly reduce vertical padding on small screens (`p-3 sm:p-4`)

On the chairman page only, use a more compact brand presentation in portrait (e.g. switch `BrandMark` from `variant="hero"` to default / smaller subtitle) so the embed gets most of the viewport. Prefer changing the chairman page props rather than redesigning BrandMark globally.

### 3. No API / custom-player changes

Keep Drive as iframe (cannot drive HTML5 `ended` or custom controls). No change to [`chairman-url.ts`](api/src/lib/chairman-url.ts) preview URL construction unless a follow-up shows a specific URL shape failing.

## Verify

- Phone portrait: Drive-mapped student sees playable preview (toolbar + video visible)
- Landscape / desktop: still looks 16:9
- “Open video” opens Drive in a new tab
- File/direct custom player still works
