# Master Prompt: Production-Safe Unified Video Player Hot-Fix

You are working on an **existing production Vite application**.

Implement a **small, production-safe hot-fix** that adds or updates a unified video player capable of rendering locally hosted MP4 videos and supported external video providers.

The player must provide a **consistent application-owned UI** regardless of the underlying video source.

## 1. Critical production instructions

This is a **production hot-fix**, not a refactoring exercise.

Prioritize:

1. Existing application stability
2. Backward compatibility
3. Minimal and focused code changes
4. Reuse of existing application architecture
5. Reliable playback
6. Consistent player UI
7. Maintainability

### DO NOT

* Rewrite existing application architecture.
* Refactor unrelated code.
* Upgrade dependencies unnecessarily.
* Introduce a video-player library unless inspection proves it is genuinely necessary.
* Replace existing routing/state/API architecture.
* Modify unrelated components.
* Change unrelated global CSS.
* Add speculative functionality.
* Assume the application uses React/Vue/etc. until the repository is inspected.
* Assume arbitrary external URLs are directly playable by HTML5 `<video>`.
* Make changes outside the feature scope.

Before writing code, inspect the repository and understand how the current production application works.

---

# 2. Inspect the repository first

Before implementing anything, inspect:

* `package.json`
* Vite configuration
* frontend framework
* application entry points
* component structure
* routing
* API/client layer
* existing media/video components
* existing CSS/styling system
* utility functions
* TypeScript configuration
* lint configuration
* test configuration
* build configuration

Search for:

* `<video>`
* existing video players
* media components
* media URLs
* upload functionality
* API media models
* iframe implementations
* YouTube integrations
* Vimeo integrations
* fullscreen implementations
* existing button components
* existing icon components
* existing progress/slider components
* existing error/loading components

If the project already has an appropriate media abstraction, **extend or reuse it rather than creating a competing implementation**.

---

# 3. Required player behavior

Create or update a unified player conceptually named:

```text
VideoPlayer
```

Use the project's existing naming conventions.

The player must have a consistent application-owned UI regardless of the source.

## Required controls

The player must expose:

1. **Play/Pause**
2. **Seekbar / timeline**
3. **Fullscreen**

These are the only player controls.

## Do NOT expose

* volume button
* volume slider
* playback speed
* settings
* next
* previous
* download
* picture-in-picture
* provider-native control bars
* unnecessary provider controls

The seekbar is explicitly required.

---

# 4. Required UI

Conceptually:

```text
┌──────────────────────────────────────────────┐
│                                              │
│                    VIDEO                     │
│                                              │
│                                              │
│                                              │
│  ▶ / ❚❚    ─────────●───────────────    ⛶   │
└──────────────────────────────────────────────┘
```

The exact visual implementation must follow the application's existing design system.

If reusable buttons, icons, sliders, or progress components already exist, use them.

Do not introduce a new UI library for this feature unless absolutely necessary.

---

# 5. Aspect ratio

The intended player aspect ratio is:

```text
9:16
```

This is a portrait/vertical video ratio.

Use the existing design system if it already has aspect-ratio utilities.

Otherwise, use:

```css
aspect-ratio: 9 / 16;
```

The video must not be distorted.

Prefer:

```css
object-fit: contain;
```

unless the existing product design explicitly requires cropping.

If the actual product requirement found in the repository contradicts this, stop and report the discrepancy rather than silently changing the expected behavior.

---

# 6. Source abstraction

The player must separate:

**player UI**

from

**video playback implementation**.

Conceptually:

```text
VideoPlayer
│
├── Shared Controls
│     ├── Play/Pause
│     ├── Seekbar
│     └── Fullscreen
│
└── Playback Adapter
      ├── HTML5 Video
      ├── YouTube
      ├── Vimeo
      └── Other explicitly supported provider
```

The shared controls should not be tightly coupled to a particular video provider.

---

# 7. Source types

Use an abstraction similar to:

```ts
type VideoSource =
  | {
      type: "file";
      url: string;
    }
  | {
      type: "direct";
      url: string;
    }
  | {
      type: "youtube";
      videoId: string;
    }
  | {
      type: "vimeo";
      videoId: string;
    };
```

However:

**Do not blindly introduce this exact type if the existing application already has a suitable media model.**

Adapt the implementation to the repository's existing API contracts and naming conventions.

The important requirement is that the player can distinguish between:

* local/application-hosted media
* direct external media
* provider-hosted videos
* unsupported URLs

---

# 8. Local MP4 playback

For videos uploaded to the application's server, use native HTML5 video.

Example concept:

```jsx
<video
  ref={videoRef}
  src={source.url}
  playsInline
  preload="metadata"
/>
```

Do NOT use native browser controls:

```jsx
controls
```

must not be used for the application's custom player UI.

The application must own:

* Play/Pause
* Seekbar
* Fullscreen

---

# 9. Native video state synchronization

For HTML5 video, synchronize the custom UI with actual media events.

Handle at minimum:

```text
loadedmetadata
timeupdate
play
pause
ended
error
```

The seekbar must use:

```text
currentTime
duration
```

and should update as playback progresses.

Conceptually:

```text
progress = currentTime / duration
```

The exact implementation should use the project's framework conventions.

Do not blindly update UI state only when the user clicks a button.

The underlying media element is the source of truth.

---

# 10. Seekbar requirements

The seekbar is required.

It must:

* display current playback progress
* allow seeking
* update while the video plays
* reflect the actual current time
* work with keyboard interaction where appropriate
* be accessible
* handle videos with unknown duration gracefully
* not crash if duration is unavailable

Do not add separate time labels unless the existing product design already requires them.

Do not add a volume slider.

Do not add playback speed.

Do not add additional controls.

### Seeking behavior

For native video:

```js
video.currentTime = targetTime;
```

or the framework-equivalent implementation.

Calculate target time based on:

```text
targetTime = duration × seekPosition
```

Handle:

* mouse interaction
* touch interaction
* keyboard accessibility

using the existing slider/progress component if one exists.

---

# 11. External direct video URLs

A direct external media URL such as:

```text
https://example.com/video.mp4
```

may be handled by native `<video>`.

However, do not assume that every external URL is a direct media resource.

External playback can fail due to:

* CORS
* authentication
* hotlink protection
* expired URLs
* unsupported MIME type
* server configuration
* lack of byte-range support
* browser limitations

Do not bypass these restrictions.

Fail gracefully.

---

# 12. YouTube

If YouTube is required by the existing application/feature, use the legitimate YouTube embedded player/IFrame API.

Do not attempt to convert a YouTube page URL into a raw video URL.

The YouTube player's own controls should be disabled/hidden where the provider permits.

The application's UI should remain:

```text
Play/Pause
Seekbar
Fullscreen
```

Use the YouTube API to implement:

* play
* pause
* current playback position
* duration
* seeking
* player state
* fullscreen behavior where appropriate

The seekbar must remain an **application-owned control**.

The provider's own control bar must not appear alongside it.

Respect YouTube's embedding and API restrictions.

If the application already contains a YouTube integration, reuse it.

---

# 13. YouTube seekbar synchronization

The YouTube implementation must expose enough information to the shared controls to provide:

```text
currentTime
duration
seek(targetTime)
play()
pause()
```

The shared seekbar should behave conceptually the same as the native HTML5 implementation.

Do not fake seek progress independently from the underlying YouTube player.

Synchronize the UI with the provider's actual playback state.

---

# 14. Vimeo

If Vimeo is an explicitly required provider, use the official Vimeo player/embed mechanism.

Expose an adapter capable of providing:

```text
play()
pause()
currentTime
duration
seek()
fullscreen()
```

Hide provider-native controls where supported.

Reuse an existing Vimeo integration if present.

Do not add Vimeo support merely for theoretical completeness if the application does not currently require it.

---

# 15. Google Drive / OneDrive

Do not implement unreliable scraping or URL manipulation for Google Drive or OneDrive sharing pages.

A URL such as:

```text
https://drive.google.com/file/d/.../view
```

is not automatically a direct video resource.

Likewise, a OneDrive sharing URL should not automatically be passed to `<video>`.

If the application already has an authenticated provider integration, inspect and reuse it.

Otherwise, treat unsupported sharing URLs as unsupported.

If future functionality requires these providers, prefer:

```text
Provider
   ↓
Backend import
   ↓
Application/object storage
   ↓
Native video playback
```

Do not implement that import pipeline as part of this hot-fix unless explicitly required.

---

# 16. Provider abstraction

Implement a common playback interface conceptually similar to:

```ts
interface VideoPlayerAdapter {
  play(): Promise<void> | void;
  pause(): Promise<void> | void;
  getCurrentTime(): number | Promise<number>;
  getDuration(): number | Promise<number>;
  seek(time: number): Promise<void> | void;
  requestFullscreen(): Promise<void> | void;
}
```

Adapt this to the project's actual architecture.

Do not over-engineer the abstraction.

If a simpler implementation fits the existing application better, use the simpler implementation.

The purpose of the abstraction is only to allow the same three controls to operate across supported playback implementations.

---

# 17. Fullscreen

Fullscreen should preferably apply to the **player container**, because the container includes the application's controls.

Conceptually:

```js
if (!document.fullscreenElement) {
  await container.requestFullscreen();
} else {
  await document.exitFullscreen();
}
```

Handle:

* enter fullscreen
* exit fullscreen
* repeated toggling
* `fullscreenchange`
* fullscreen errors
* browser limitations
* mobile browser differences

The fullscreen button should reflect the actual fullscreen state.

Use the provider's fullscreen API where required for embedded providers.

Do not assume all browsers behave identically.

---

# 18. Player controls visibility

The application must not expose provider-native controls.

For HTML5:

* do not use `controls`

For YouTube/Vimeo:

* disable/hide provider controls using officially supported mechanisms where possible

The visible application UI should contain only:

```text
Play/Pause
Seekbar
Fullscreen
```

Do not add a secondary provider control layer.

---

# 19. Control behavior

### Play/Pause

When paused:

```text
Play icon
```

When playing:

```text
Pause icon
```

The UI must reflect actual playback state.

### Seekbar

When playing:

```text
progress updates continuously
```

When paused:

```text
progress remains at current position
```

When the user seeks:

```text
underlying player position changes
```

### Fullscreen

When not fullscreen:

```text
Enter fullscreen icon
```

When fullscreen:

```text
Exit fullscreen icon
```

Use the application's existing iconography.

---

# 20. Accessibility

The custom controls must be accessible.

Provide:

* semantic buttons
* accessible labels
* keyboard support
* visible focus states
* accessible seekbar semantics

Examples:

```text
Play video
Pause video
Seek video
Enter fullscreen
Exit fullscreen
```

Do not rely solely on icons.

If the application already supports localization, use its translation system.

Do not hardcode English strings if the project has an established i18n mechanism.

---

# 21. Loading states

Reuse existing loading/skeleton components.

The player should reserve its aspect-ratio space immediately to prevent layout shift.

Do not introduce unnecessary animations.

A minimal loading state is sufficient.

---

# 22. Error handling

Playback errors must never crash the application.

Handle:

* invalid source
* unsupported media
* network failure
* provider initialization failure
* provider embedding failure
* CORS failure
* expired URL
* unavailable video
* fullscreen failure
* unknown duration

Use an existing application error component if available.

Otherwise, provide a minimal user-facing message such as:

```text
Unable to play this video.
```

Do not expose stack traces or raw exceptions to users.

Use the application's existing logging/error-reporting mechanism.

Do not introduce a new logging service.

---

# 23. Security

Treat external URLs as untrusted.

Do not:

* inject arbitrary HTML
* construct unsafe HTML strings
* embed arbitrary websites
* bypass provider restrictions
* attempt to extract protected video URLs
* bypass CORS
* download provider-protected media

For iframe providers, use an explicit provider allowlist.

Only support providers that have been deliberately implemented.

---

# 24. API compatibility

Inspect the existing API before modifying it.

Prefer consuming the existing API response.

Do not perform a backend migration simply to make the player architecture theoretically cleaner.

If backend changes are necessary:

* keep them backwards compatible
* preserve existing response fields
* add fields rather than replacing them
* validate inputs
* make the smallest possible change

If the existing API already returns something like:

```json
{
  "url": "..."
}
```

consider adapting it on the frontend instead of changing the API contract.

---

# 25. URL/provider detection

If the current API only supplies URLs, create a small deterministic normalizer.

It should identify supported sources such as:

```text
local/direct media
YouTube
Vimeo
unsupported
```

Prefer explicit backend metadata over URL parsing when available.

Do not add automatic support for every imaginable provider.

Do not interpret arbitrary webpages as video sources.

---

# 26. Media server considerations

If videos are served from the application's VPS:

Ensure the existing media-serving infrastructure supports normal video delivery.

Where applicable, video responses should support HTTP byte-range requests.

This is important for seeking.

Do not redesign the media server as part of this frontend hot-fix unless inspection reveals an existing blocking issue.

If Nginx or another existing web server already handles `/media`, preserve that architecture.

---

# 27. Performance

Do not load provider SDKs unnecessarily.

Provider scripts should ideally be loaded:

* only when the corresponding provider is actually used
* only once
* without creating duplicate script tags

Avoid unnecessary re-renders during playback.

For native video, do not update unrelated application state on every `timeupdate`.

Keep playback state local to the player unless the application explicitly needs global playback state.

Do not introduce global state for a local player feature without a demonstrated requirement.

---

# 28. Mobile behavior

The player must work on mobile browsers.

Use:

```html
playsinline
```

for native video where appropriate.

Ensure:

* touch seeking works
* controls remain accessible
* fullscreen behavior is handled appropriately
* the 9:16 aspect ratio remains correct
* controls don't overflow the player
* the seekbar is large enough to interact with comfortably

Do not rely solely on hover behavior.

---

# 29. Testing

Before considering the feature complete, test:

## Local MP4

* video loads
* Play works
* Pause works
* Seekbar displays progress
* seeking works
* Fullscreen works
* fullscreen exit works
* no native browser controls appear
* no volume control appears
* no settings appear
* no next/previous controls appear
* aspect ratio is correct
* video is not distorted

## Direct external MP4

* video loads when CORS/provider configuration allows it
* Play/Pause works
* seekbar works
* seeking works
* fullscreen works
* playback failure is handled
* application does not crash

## YouTube, if supported

* embed loads
* provider-native controls are hidden where supported
* Play/Pause works
* seekbar displays actual progress
* seeking works
* duration is synchronized
* fullscreen works
* provider failures are handled
* no duplicate controls appear

## Vimeo, if supported

Perform the equivalent tests.

## Unsupported URLs

* no crash
* clear error state
* no arbitrary iframe
* no unsafe URL handling

## Responsive

Test:

* desktop
* tablet
* mobile
* portrait
* landscape

## Regression

Verify:

* existing routes
* existing components
* existing media functionality
* existing authentication
* existing API functionality

remain unaffected.

---

# 30. Automated validation

Run the project's existing:

* lint
* type checking
* unit tests
* integration tests
* production build

Use commands already defined in `package.json`.

Do not invent a new test framework.

If focused tests are appropriate, add them using the project's existing test infrastructure.

At minimum, verify that the production build succeeds.

---

# 31. Final diff inspection

After implementation, inspect the complete git diff.

Look specifically for:

* unrelated files
* unrelated formatting changes
* unnecessary dependency changes
* lockfile changes
* debug statements
* console logging
* temporary code
* hardcoded development URLs
* unused imports
* dead code
* duplicate components
* unsafe iframe handling
* API breaking changes
* unnecessary CSS changes

Revert unrelated changes.

Keep the final patch as small as reasonably possible.

---

# 32. Production hot-fix checklist

Before declaring the task complete:

* [ ] Existing architecture was inspected.
* [ ] Existing media/video functionality was reused where appropriate.
* [ ] No unnecessary video-player dependency was added.
* [ ] Local MP4 playback works.
* [ ] Direct external media works where browser/provider rules allow.
* [ ] Supported provider playback uses legitimate provider APIs/embeds.
* [ ] Unsupported external URLs fail gracefully.
* [ ] Exactly three player functions are exposed:

  * [ ] Play/Pause
  * [ ] Seekbar
  * [ ] Fullscreen
* [ ] No volume control.
* [ ] No settings control.
* [ ] No playback-speed control.
* [ ] No next/previous controls.
* [ ] No download control.
* [ ] No picture-in-picture control.
* [ ] No provider-native control bar is unnecessarily visible.
* [ ] Seekbar reflects actual playback position.
* [ ] Seeking changes the actual playback position.
* [ ] Fullscreen works.
* [ ] Fullscreen state is reflected correctly.
* [ ] 9:16 aspect ratio is maintained.
* [ ] Video is not distorted.
* [ ] Loading states are handled.
* [ ] Playback errors are handled.
* [ ] Accessibility is implemented.
* [ ] External URLs are validated/allowlisted where applicable.
* [ ] Mobile behavior is acceptable.
* [ ] Existing application behavior is unchanged.
* [ ] Lint passes.
* [ ] Type checking passes where applicable.
* [ ] Existing tests pass.
* [ ] Production build passes.
* [ ] Final diff contains only intended changes.

---

# 33. Implementation philosophy

Follow this hierarchy:

```text
Existing project implementation
        ↓
Existing browser API
        ↓
Existing dependency
        ↓
Small focused implementation
        ↓
New dependency only when genuinely necessary
```

Do not over-engineer this feature.

The desired consumer API should conceptually be:

```tsx
<VideoPlayer source={source} />
```

The consumer should not need to know whether the source is:

* local MP4
* direct external MP4
* YouTube
* Vimeo
* another explicitly supported provider

Internally, the player may use different playback adapters.

Externally, the UI remains consistent:

```text
┌──────────────────────────────────────────────┐
│                                              │
│                    VIDEO                     │
│                                              │
│                                              │
│                                              │
│  ▶ / ❚❚    ──────────●───────────────    ⛶   │
└──────────────────────────────────────────────┘
```

**The only user-facing player controls are Play/Pause, Seekbar, and Fullscreen.**

Most importantly, this is a **production hot-fix**. Prefer a boring, predictable, small implementation over a sophisticated rewrite. Preserve existing behavior and architecture wherever possible.
