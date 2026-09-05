---
name: Attendance socket realtime
overview: Standardize attendance live updates so projector/session UIs react instantly to `attendance:marked` via an enriched socket payload and one shared admin hook, with HTTP polling only as a disconnected fallback.
todos:
  - id: enrich-payload
    content: Add recordId + studentName to AttendanceMarkedPayload and all emit sites; mirror types in admin/student socket clients
    status: completed
  - id: live-hook
    content: "Create useAttendanceSessionLive: subscribe, patch att-status cache, announce name, soft-invalidate, livePollMs"
    status: completed
  - id: refactor-toasts
    content: Extend useAttendanceMarkToasts for direct socket announce with recordId dedupe
    status: completed
  - id: wire-surfaces
    content: Use shared hook on display, attendance-qr, and live chip; remove duplicated listeners
    status: completed
  - id: deploy-note
    content: Append deploy/CHANGES.md for api + admin rebuild/restart
    status: completed
isProject: false
---

# Standardize Attendance Realtime Updates

## Problem

Socket.IO is already emitting and clients partially listen, but present-mode UX is still **HTTP-dependent**:

- [`AttendanceMarkedPayload`](api/src/socket/types.ts) has `studentId` + `presentCount` but **no `studentName` / `recordId`**, so the hall name flash cannot render from the event alone.
- [`attendance-qr-display.tsx`](admin/src/pages/admin/attendance-qr-display.tsx) only `subscribeSession`s and slows polling; it has **no local `attendance:marked` handler**. It relies on global [`SocketProvider`](admin/src/components/socket-provider.tsx) invalidation → refetch → [`useAttendanceMarkToasts`](admin/src/lib/attendance-mark-toasts.ts) diffing `recentMarks`.
- [`attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx) invalidates on socket, but still waits for refetch before toasts/count change.
- This contradicts the accepted realtime plan: *“On `attendance:marked`, update the live present count overlay without refetching the whole status.”*

```mermaid
flowchart LR
  StudentMark[Student marks] --> ApiMark[validateAndMark]
  ApiMark --> Emit[emitAttendanceMarked]
  Emit --> SessionRoom[session room]
  SessionRoom --> LiveHook[useAttendanceSessionLive]
  LiveHook --> PatchCache[patch att-status cache]
  LiveHook --> Announce[name flash + toast]
  LiveHook --> SoftInvalidate[background invalidate roster]
```

## Chosen standard

**Socket-first, enriched payload, shared admin live hook.**  
On `attendance:marked`, immediately patch UI/cache (name flash + `presentCount`); soft-invalidate queries for roster consistency; keep slow poll only when the socket is disconnected.

## 1. Enrich server payload

Update [`api/src/socket/types.ts`](api/src/socket/types.ts) `AttendanceMarkedPayload`:

```ts
{
  sessionId: string;
  recordId: string;
  studentId: string;
  studentName: string;
  status: 'present' | 'absent';
  source: string;
  presentCount: number;
  courseId?: string | null;
}
```

In [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts) at all three emit sites (`validateAndMark`, `validateAndCheckIn`, `adminMarkAttendance`):

- Load/include student display name via existing `studentDisplayName`.
- Pass `recordId` from the created/updated record.
- Always send numeric `presentCount`.

Mirror the same type in [`admin/src/lib/socket.ts`](admin/src/lib/socket.ts) and [`student/src/lib/socket.ts`](student/src/lib/socket.ts) (standalone apps — duplicate types, do not share a package).

## 2. Shared admin hook: `useAttendanceSessionLive`

Add [`admin/src/hooks/use-attendance-session-live.ts`](admin/src/hooks/use-attendance-session-live.ts) that owns the standard contract:

1. `subscribeSession(sessionId)` / unsubscribe on unmount (via existing `useSocket()`).
2. On `attendance:marked` for this `sessionId`:
   - Call a small announcer API (toast + present-mode overlay name).
   - `queryClient.setQueryData` on `['att-status', sessionId, …]` to:
     - set `session.presentCount` from payload
     - prepend a mark stub into `recentMarks` when `status === 'present'` (id = `recordId`, name = `studentName`)
   - Soft `invalidateQueries` for `att-status` / `att-status-roster` (reconcile absents/registered without blocking UI).
3. On `attendance:session:changed` / `attendance:qr:rotated` for this session: invalidate `att-status` (existing live-sync for QR stays as-is).
4. Export `livePollMs()`: `isSocketConnected() ? 15_000 : 2_000` for all callers.

Refactor [`useAttendanceMarkToasts`](admin/src/lib/attendance-mark-toasts.ts) so the live hook can **announce directly** from the socket payload (not only by diffing HTTP marks). Keep mark-diff as a safety net for poll/refetch paths so duplicate toasts are suppressed via the same `seenIds` set (keyed by `recordId`).

## 3. Wire every admin attendance live surface

Use the shared hook in:

- [`admin/src/pages/admin/attendance-qr-display.tsx`](admin/src/pages/admin/attendance-qr-display.tsx) — primary projector path
- [`admin/src/pages/admin/attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx) — replace ad-hoc `useSocketEvent` + duplicate poll helper
- [`admin/src/components/live-attendance-qr-chip.tsx`](admin/src/components/live-attendance-qr-chip.tsx) — subscribe + patch count; use `attendanceStatusPath` for scope-safe status fetches

Remove page-local duplicated subscribe/invalidate logic once the hook covers it. Keep [`SocketProvider`](admin/src/components/socket-provider.tsx) broad `attendance` invalidation for lists/dashboard; session pages should not depend on that alone for the name flash.

## 4. Polling policy (fallback only)

For active sessions on display / session / chip:

- Socket connected → `refetchInterval` **15s** (safety net only)
- Socket disconnected → **2s**
- Inactive / closed → no interval

Do not remove polling entirely until this path is verified on a projector window.

## 5. Student side (already mostly correct)

[`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx) already reacts to `attendance:marked` for `user.id`. After payload enrichment, no student UX change required beyond type sync; keep `loadContext()` on mark for authoritative status.

## 6. Deploy note

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): api restart + admin (and student if types/client rebuild) rebuild. No new env vars.

## Acceptance checks

- Open present mode display; student marks QR/check-in → within ~200ms: present count increments and bottom-right “Just marked” shows the name **without waiting for the 15s poll**.
- Same behavior on the session page (toast + counts) and sidebar live chip count.
- With DevTools Network throttling / socket forced offline, 2s polling still eventually updates.
- Re-mark / admin override does not double-flash the same `recordId`.
- Program-scoped display status fetches continue to work (existing scope/QR collegeId path unchanged).
