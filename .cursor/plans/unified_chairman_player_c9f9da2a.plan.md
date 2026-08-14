---
name: Unified chairman player
overview: Upgrade the student chairman player to PLAYER.md’s application-owned Play/Pause, Seekbar, and Fullscreen UI, while keeping this product’s 16:9 landscape stage and the existing mandatory-watch gate for uploaded/direct videos.
todos:
  - id: html5-chrome
    content: Add student Slider and expand ChairmanPlayer with HTML5 play/pause, seekbar, container fullscreen (16:9, no native controls)
    status: completed
  - id: youtube-adapter
    content: Add YouTube IFrame API adapter behind the same three controls; load script only for YouTube
    status: completed
  - id: page-wire
    content: "Wire chairman page: unified player for file/direct/youtube; keep Drive/OneDrive iframe; keep mandatory-watch gate for file/direct"
    status: completed
isProject: false
---

# Unified chairman player (PLAYER.md hot-fix)

PLAYER.md is a production-safe unified player spec. Two product overrides you confirmed:

- **Aspect:** keep **16:9 landscape** (`aspect-video`), not PLAYER.md’s 9:16.
- **Controls:** follow PLAYER.md — **Play/Pause + Seekbar + Fullscreen**. Seeking is allowed. Continue still requires a real `ended` for `file` / `direct`.

No new video-player library. No architecture rewrite. Mandatory-watch API (`progress` / `complete`) stays as it is.

## Current vs target

[`student/src/components/chairman-player.tsx`](student/src/components/chairman-player.tsx) is HTML5-only: play/pause overlay, auto-fullscreen on play, **no seekbar**, no fullscreen button.

Target chrome (design-system buttons + lucide `Play` / `Pause` / `Maximize` / `Minimize`):

```text
[ VIDEO 16:9, object-contain ]
[ Play/Pause | ────●──── seek | Fullscreen ]
```

## Playback adapters (same chrome)

Reuse existing [`playback.provider`](api/src/lib/chairman-url.ts) from `GET /api/students/me/chairman-video`. Do not invent a parallel source model.

| Provider | Adapter | Continue gate |
|---|---|---|
| `file`, `direct` | Native `<video>` (no `controls`) | Keep: `ended` → POST progress → enable Continue; `complete` still 400 until then |
| `youtube` | Official IFrame API, provider bar hidden (`controls: 0`) | Ungated (same as today’s embed) |
| `gdrive`, `onedrive` | **Keep current preview iframe** | Ungated |
| anything else | Error: “Unable to play this video.” | Enabled (missing/unsupported) |

Drive/OneDrive stay iframes: the app already stores those links; PLAYER.md’s “backend import to object storage” is out of this hot-fix. Do not scrape Drive into `<video>`. **Do not add Vimeo.**

Optional additive API field (backward compatible): include `videoId` on YouTube playback so the student app does not re-parse URLs. No migration.

## HTML5 adapter

Sync UI from media events: `loadedmetadata`, `timeupdate`, `play`, `pause`, `ended`, `error`. Seekbar uses `currentTime / duration`; seek with `video.currentTime = duration * position`. Handle unknown duration without crashing.

`playsInline`, no download/PiP, no native `controls`. Timeupdate state stays **local to the player**.

Express [`res.sendFile`](api/src/modules/chairman/routes.ts) already supports byte-range; do not change the media server unless seeking is broken.

Stop auto-entering fullscreen on Play. Fullscreen toggles the **player container** (video + chrome). On enter, try `screen.orientation.lock('landscape')`; ignore failure. Reflect real `fullscreenchange`.

## YouTube adapter

Load `https://www.youtube.com/iframe_api` **once**, only when `provider === 'youtube'`. Map play/pause/seek/time/duration/ended through `YT.Player`. Same chrome. Fullscreen the container. Failures → same “Unable to play this video.”

## Seekbar UI

Student has [`Progress`](student/src/components/ui/progress.tsx) (not seekable) and no Slider. Add shadcn `Slider` in `student/` (`npx shadcn@latest add slider`) and use it for the timeline (touch-friendly, labeled “Seek video”). No time labels, volume, or speed.

## Chairman page

[`student/src/pages/chairman.tsx`](student/src/pages/chairman.tsx): route `file`/`direct`/`youtube` into the unified player; keep Drive/OneDrive iframe + `aspect-video`; keep Continue copy and gate for native sources. Loading: reserved 16:9 + existing `Spinner`. Errors: existing muted empty/error treatment, no stack traces.

## Out of scope

- 9:16 portrait
- Play-only (no seekbar)
- Vimeo
- Drive import pipeline
- New npm video libraries
- Changing `complete` / `progress` contracts except optional `videoId` on GET playback
