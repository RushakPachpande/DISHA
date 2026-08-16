---
name: React-player chairman hotfix
overview: Replace the custom ChairmanPlayer with react-player (native controls) for uploaded, direct, and YouTube videos. Keep Drive/OneDrive as their own iframes with a simple landscape-on-portrait frame. Delete the custom YouTube IFrame/chrome stack. Leave API streaming and admin upload-first changes in place.
todos:
  - id: install-rp
    content: Add react-player to student; rewrite ChairmanPlayer as native-controls wrapper
    status: completed
  - id: delete-custom
    content: Delete youtube-iframe.ts and custom chrome/fullscreen/aspect code
    status: completed
  - id: page-paths
    content: "Chairman page: ReactPlayer for file/direct/YouTube; keep Drive/OneDrive EmbedShell"
    status: completed
  - id: verify-tsc
    content: Typecheck student app
    status: completed
isProject: false
---

# React-player chairman hotfix

## Locked decisions

- **`react-player` v3** (latest stable, currently 3.4.0) in `student/` only. Use native `controls` — seek, play/pause, fullscreen, and YouTube quality come from the browser/YouTube UI. No custom chrome, no Media Chrome, no quality menu of our own.
- **Do not** feed Drive/OneDrive into react-player. Those stay as provider iframes (Drive `/preview`, OneDrive embed). Ignore Drive control APIs.
- **Revert the custom player**, not the rest of chairman: delete YouTube IFrame helper and custom seekbar/fullscreen/aspect-ratio code. Keep API Range streaming + `access_token` query, watch-to-continue gating for file/direct, admin 250 MB upload-first copy.
- Landscape-on-portrait: chairman videos are treated as **16:9**. Native fullscreen is the rotate-to-watch path. Drive gets a taller mobile frame so Google’s landscape player is not clipped.

```mermaid
flowchart LR
  file[FILE or direct mp4]
  yt[YouTube]
  drive[Drive or OneDrive]
  rp[ReactPlayer controls playsInline]
  iframe[Provider iframe]
  file --> rp
  yt --> rp
  drive --> iframe
```

## 1. Install and replace the player

In [`student/`](student/package.json): `npm install react-player` (resolves to current stable 3.x).

Rewrite [`student/src/components/chairman-player.tsx`](student/src/components/chairman-player.tsx) as a thin wrapper:

- `src` for file/direct (existing tokenized `/api/chairman/media/...` URL) or YouTube (`https://www.youtube.com/watch?v=${videoId}`).
- Props: `controls`, `playsInline`, `width="100%"`, `style={{ width: '100%', height: 'auto', aspectRatio: '16 / 9' }}` inside a `rounded-xl overflow-hidden bg-black` shell.
- `onEnded` / `onError` wired through (watch gate stays server-side).
- No Slider, no custom fullscreen, no `object-contain` aspect hacks, no YouTube IFrame API.

Delete [`student/src/lib/youtube-iframe.ts`](student/src/lib/youtube-iframe.ts). Leave [`student/src/components/ui/slider.tsx`](student/src/components/ui/slider.tsx) (shared UI; unused after this is fine).

## 2. Student page: two paths only

In [`student/src/pages/chairman.tsx`](student/src/pages/chairman.tsx):

- **file | direct | youtube (with videoId)** → `ChairmanPlayer` / ReactPlayer.
- **gdrive | onedrive | youtube-without-id** → existing `EmbedShell` iframe (Drive `/preview` stays; Open video still maps Drive `/preview` → `/view`).
- Keep Continue gating: file/direct require `ended` (or play error); embeds ungated.

Do not change [`api/src/lib/chairman-url.ts`](api/src/lib/chairman-url.ts) or media streaming.

## 3. Landscape on portrait phones (simple)

- **ReactPlayer:** 16:9 full card width. Native fullscreen control is how students watch landscape full-screen; `playsInline` keeps iOS from hijacking the page.
- **Drive/OneDrive iframe:** keep a tall mobile frame so a landscape clip plus Drive chrome is visible while the phone is portrait:
  - `h-[min(72dvh,640px)] w-full` on small screens
  - `landscape:max-md:h-[min(85dvh,100svh)]` when the phone is already rotated
  - `md:aspect-video md:h-auto` on desktop
- Keep [`AuthShell`](student/src/components/auth-shell.tsx) `player` top-align and compact BrandMark on chairman — that is layout, not custom player chrome.

No `screen.orientation.lock` (unreliable on iOS; caused prior trial-and-error).

## 4. Out of scope

- Admin mapping/upload/250 MB, auto-map, import.
- React Player for Drive.
- Custom quality selector.

## 5. Verify (fast)

- Uploaded mp4: native controls (play/pause, seek, fullscreen); Continue after `ended`.
- YouTube mapping: YouTube controls including quality.
- Drive mapping on a portrait phone: iframe visible (not a ~200px clipped strip); Open video opens `/view`.
- `npx tsc -b` in `student/`.
