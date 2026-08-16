---
name: Attendance mark toasts
overview: Extend the existing 2s attendance status poll to include recent check-ins, then show a Sonner toast on the QR page whenever a new student marks attendance—no WebSockets.
todos:
  - id: api-status-marks
    content: Extend GET /admin/:id/status to return recentMarks with student display names
    status: completed
  - id: qr-toast-diff
    content: Diff recentMarks on AttendanceQrPage poll; baseline then toast.success for new marks
    status: completed
  - id: present-zindex
    content: Ensure Sonner toasts remain visible above present-mode fullscreen if needed
    status: completed
isProject: false
---

# Attendance mark notification toasts

## Approach

Reuse the QR page’s existing React Query poll (`refetchInterval: 2000` while `session.active`) in [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx). Extend the status API so each poll also returns recent marks; the page diffs record IDs and fires Sonner toasts for new ones (Sonner is already wired via `Toaster` in [`admin/src/App.tsx`](admin/src/App.tsx)).

```mermaid
sequenceDiagram
  participant Student
  participant API
  participant AdminQR
  Student->>API: POST /api/attendance/mark
  API-->>Student: ok
  loop every 2s while active
    AdminQR->>API: GET /admin/:id/status
    API-->>AdminQR: session + recentMarks
    AdminQR->>AdminQR: toast new record ids
  end
```

## API

Update [`GET /api/attendance/admin/:id/status`](api/src/modules/attendance/routes.ts):

- Keep current `session` payload from `serializeAdminSession`.
- Also return `recentMarks`: attendance records for this session, newest first, each with:
  - `id`
  - `scannedAt`
  - `studentName` — `fullName`, else `firstName` + `lastName`, else email
- Include student select fields needed for that name; no schema/migration change.

Shape:

```ts
{
  session: SessionInfo,
  recentMarks: Array<{ id: string; studentName: string; scannedAt: string }>
}
```

## Admin QR page

In [`attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx):

1. Widen the status query type to include `recentMarks`.
2. Keep a `useRef<Set<string>>` of seen record IDs.
3. On each successful poll:
   - **First baseline** (empty set / first response): add all current mark IDs with **no** toasts (avoids flooding when opening a session that already has marks).
   - **Later polls**: for each mark whose `id` is not in the set, call `toast.success` and add the id.
4. Message format (gender-neutral, matches your example):

   `{studentName} just marked attendance in {session.name}`

   Example: `Rahul Patil just marked attendance in Day 1 - Inauguration`

5. Works in both normal view and **Present mode** (same query; global `Toaster`). If present-mode `z-50` covers toasts, bump Sonner toast z-index slightly so they stay visible over the fullscreen QR.

No WebSockets, no new deps, no student-app changes.

## Out of scope

- Live list UI of all present students (count + toast only)
- WebSockets / SSE
- Notifying on other admin pages
