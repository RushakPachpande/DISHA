---
name: iOS FS and streaming
overview: Fix iOS Safari fullscreen by using the video element’s native `webkitEnterFullscreen`, and stop waiting for a full blob download by streaming `/api/chairman/media` with Range requests and a short-lived query token so playback can start immediately.
todos:
  - id: api-media-stream
    content: Accept query access_token on GET /api/chairman/media only; sendFile with Range; skip rate limit for that path
    status: completed
  - id: student-stream-src
    content: Play file videos from authenticated media URL immediately; remove blob download wait
    status: completed
  - id: ios-fullscreen
    content: "iOS: webkitEnterFullscreen on the video element; keep container fullscreen elsewhere"
    status: completed
isProject: false
---

# iOS fullscreen and streaming playback

## Why it is slow and why iOS fullscreen fails

The student page currently **downloads the entire `.mp4` as a blob** (so `Authorization: Bearer` can be sent), then plays a local object URL. Playback cannot start until the whole file arrives.

```46:68:student/src/pages/chairman.tsx
  useEffect(() => {
    // ...
    const blob = await api<Blob>(playback.url);
    objectUrl = URL.createObjectURL(blob);
    setFileSrc(objectUrl);
  }, [playback]);
```

Fullscreen calls `host.requestFullscreen()` on the **container**. iOS Safari does not support that. It only fullscreens the `<video>` via `webkitEnterFullscreen()`. Android/Chrome already work.

```75:90:student/src/components/chairman-player.tsx
async function toggleContainerFullscreen(host: HTMLElement) {
  if (!document.fullscreenElement) {
    await host.requestFullscreen();
    // ...
  }
}
```

`<video src="/api/chairman/media/...">` cannot send the Bearer header. Auth stays Bearer-only in [`api/src/middleware/auth.ts`](api/src/middleware/auth.ts). Media is served with Express `sendFile`, which already supports HTTP Range — the blob fetch is what blocks streaming.

## 1. Stream the file (no full download)

**API** ([`api/src/modules/chairman/routes.ts`](api/src/modules/chairman/routes.ts))

- On `GET /api/chairman/media/:filename` only, accept the same JWT as `Authorization: Bearer` **or** `?access_token=`. Do not add query tokens to other routes.
- Keep the existing student filename check.
- Call `res.sendFile(filePath, { acceptRanges: true })` so Safari/Chrome can buffer and seek.

**Rate limit** ([`api/src/app.ts`](api/src/app.ts))

- Skip the global `/api` limiter for `GET /chairman/media/*`. Range playback issues many small requests; a lab NAT would otherwise 429.

**Student** ([`student/src/pages/chairman.tsx`](student/src/pages/chairman.tsx))

- Remove the blob `useEffect`.
- For `mode === 'file'`, set player `src` immediately to  
  `/api/chairman/media/<file>?access_token=<jwt>`  
  using the in-memory token from `useAuth()` (15m access JWT; chairman clips are short).
- `direct` URLs stay as-is (already streamed).
- Drop `waitingForFile` / `fileSrc`. Continue still requires `ended` from the player.

**Player** ([`student/src/components/chairman-player.tsx`](student/src/components/chairman-player.tsx))

- Keep `playsInline` (required for inline custom chrome on iOS).
- Use `preload="auto"` so buffering starts as soon as `src` is set.

## 2. iOS native video fullscreen

In [`chairman-player.tsx`](student/src/components/chairman-player.tsx), fullscreen click:

1. If the `<video>` has `webkitEnterFullscreen` (iOS): call it (user gesture is the button). Exit with `webkitExitFullscreen` when `webkitDisplayingFullscreen`.
2. Else: keep container `requestFullscreen()` (Android/desktop), including optional landscape lock.

Listen to `webkitbeginfullscreen` / `webkitendfullscreen` plus `fullscreenchange` so the maximize/minimize icon stays in sync.

YouTube stays on container fullscreen (iframe; no HTML5 video to promote). Drive/OneDrive keep `allowFullScreen` on the iframe.

```mermaid
flowchart TD
  tap[Fullscreen button]
  ios{webkitEnterFullscreen?}
  native[iOS native video fullscreen]
  container[Container Fullscreen API]
  tap --> ios
  ios -->|yes| native
  ios -->|no| container
```

## Out of scope

No change to the Continue gate, OpenRouter, or auto-map. No MSE/MediaSource (weak on iOS, unnecessary if Range streaming works).
