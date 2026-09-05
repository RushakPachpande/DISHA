---
name: mobile-attendance-webview-guard
overview: ""
todos:
  - id: webview-gate
    content: Wrap student App in WebViewGate that renders roadblock on in-app browser detection
    status: completed
  - id: webview-roadblock
    content: Create WebViewRoadblock component with Android intent, iOS copy-link, and desktop fallback
    status: completed
  - id: extend-ua-regex
    content: Extend in-app browser regex in attendance-permissions.ts for Discord, Telegram, and generic WebView signatures
    status: completed
  - id: action-triggered-probe
    content: Restructure AttendancePage so primary action button triggers permission probe and recovery UI
    status: completed
  - id: polish-recovery-ui
    content: Restyle AttendancePermissionGate as native utility alert with crisp status badges and numbered steps
    status: completed
  - id: deploy-note
    content: Append deploy/CHANGES.md entry for student rebuild and re-serve
    status: completed
isProject: false
---

# Mobile Attendance WebView Guard & Permission Recovery

## Goal
Add a global WebView roadblock that fires on app load and a polished, mobile-first permission recovery fallback for the student attendance flow, while preserving the existing QR parser, geofence submission, and camera/geolocation probe logic.

## What is already in place
The student app already has a working foundation in [`student/src/lib/attendance-permissions.ts`](student/src/lib/attendance-permissions.ts) and [`student/src/components/attendance-permission-gate.tsx`](student/src/components/attendance-permission-gate.tsx):
- In-app browser detection (`classifyDevice`) covers Instagram, FB, WhatsApp, Twitter, TikTok, Snapchat, and generic in-app markers.
- `probeAttendanceHardware` / `probeLocationOnly` sequentially check geolocation, then rear camera, and stop the camera stream after verification.
- `AttendancePermissionGate` renders alerts, checklists, and OS-specific manual unblock steps.

The gaps against the requested plan are:
1. The roadblock is page-level (attendance) only, not global on app load.
2. The roadblock is a warning alert, not a full-screen professional card with an Android Intent button and iOS Copy Link button.
3. The permission probe auto-runs on page load; the user wants it tied to the primary **Scan QR Code** / **Check In** action button.
4. The recovery UI needs crisper status badges and a native smartphone utility alert feel.
5. The regex should explicitly include Discord, Telegram, and generic `wv`/`WebView` signatures.

## Files to modify / create

| Path | Action | Purpose |
|---|---|---|
| [`student/src/App.tsx`](student/src/App.tsx) | Modify | Wrap the app in a `WebViewGate` that detects in-app browsers on first render and renders the roadblock instead of the app shell. |
| [`student/src/components/webview-roadblock.tsx`](student/src/components/webview-roadblock.tsx) | Create | Full-screen roadblock card with platform-specific escape buttons: Android System Intent to Chrome, iOS "Copy Link" + Open in Safari instructions, desktop/other fallback. |
| [`student/src/lib/attendance-permissions.ts`](student/src/lib/attendance-permissions.ts) | Modify | Extend `IN_APP_UA` to include Discord, Telegram, and generic `wv` / `WebView` / `Version/\d` markers; keep existing helpers intact. |
| [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx) | Modify | Restructure the pending state so the primary **Scan QR Code** / **Check In** button triggers the permission probe; surface the recovery UI only when the probe fails. |
| [`student/src/components/attendance-permission-gate.tsx`](student/src/components/attendance-permission-gate.tsx) | Modify | Restyle the recovery state to a rounded-card native utility alert with crisp status badges, numbered steps, and a prominent **Try Again** button. |
| [`deploy/CHANGES.md`](deploy/CHANGES.md) | Modify | Append deployment steps because student frontend changes require a rebuild and re-serve on the VPS. |

## Implementation approach

### Global WebView gate
- Add a `WebViewGate` component in [`student/src/App.tsx`](student/src/App.tsx) that calls `classifyDevice()` during initial render.
- If `in-app` is detected, render the new `WebViewRoadblock` component instead of the `<BrowserRouter>` tree.
- The gate does not depend on auth state, so it can block before the app shell is mounted.

### Roadblock UI
- Build `WebViewRoadblock` from existing shadcn primitives (`Card`, `Button`, `Alert`) and Tailwind.
- Android: construct the current page URL as an `intent://` link and provide a "Open in Chrome" button that tries `package=com.android.chrome` with a fallback to the default browser.
- iOS: show a short numbered instruction list (tap share icon → Open in Safari) and a "Copy link" button that writes `window.location.href` to the clipboard.
- Desktop/other: show a generic "Use Chrome, Safari, or Edge" message.

### Permission probe flow
- In [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx), when the attendance session is pending and can be scanned, render the primary action button first.
- Clicking the button sets `checking` and calls the existing probe helper (`probeAttendanceHardware` for QR, `probeLocationOnly` for check-in).
- If the probe returns `ready`, immediately start the scanner or submit the check-in as appropriate.
- If the probe returns `blocked`, `location`, `camera`, `in-app`, or `insecure`, render `AttendancePermissionGate` inline with the recovery UI.
- Keep the existing `startCamera`, `stopScan`, and `submitMark` logic unchanged; only the entry point and the loading/recovery presentation change.

### Recovery UI polish
- Restyle `AttendancePermissionGate` to use a rounded card with a clean header, status badges per permission, and a single numbered step list for the detected failure.
- Use the existing `ChecklistRow` but refine badges ("Granted", "Blocked", "Checking…").
- Ensure the primary **Try Again** button is visually prominent and re-runs the probe.

### Browser fallback
- `classifyDevice` already returns `other` for desktop browsers; the global gate will not block them.
- The permission recovery steps already fall back to generic browser instructions when the OS is not iOS/Android.
- No additional desktop-specific code is needed beyond verifying that the `other` branch remains safe.

## Verification
- Run `npx tsc --noEmit` in `student/` to confirm no new TypeScript errors.
- Run `npm run build` in `student/` to confirm the bundle builds.
- Manually test the WebView regex against sample user agents (Instagram, WhatsApp, Discord, Telegram, generic Android WebView).
- Confirm that the QR scanner still auto-starts after permissions are granted and that the camera stream is stopped before the scanner takes over.

## Deployment note
Append a new entry to [`deploy/CHANGES.md`](deploy/CHANGES.md) because the student frontend must be rebuilt and re-served.