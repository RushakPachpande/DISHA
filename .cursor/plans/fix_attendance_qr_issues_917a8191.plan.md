---
name: Fix attendance QR issues
overview: Fix the student camera regression from the far-scan edit, enforce attendance-before-quiz on the server and student UI (always require a today attendance record), and restructure the admin QR preview/present pages so the code fits the viewport with zoom controls.
todos:
  - id: fix-camera-fallback
    content: "Fix student scanner: progressive camera fallback, capped qrbox, safer preview CSS in attendance.tsx"
    status: completed
  - id: attendance-quiz-gate-api
    content: Add assertTodayAttendanceMarked + call from attempts/start; expose attendanceMarkedToday on quizzes/active and dashboard
    status: completed
  - id: attendance-quiz-gate-ui
    content: "Student quiz-list + home: warning ConfirmDialog when attendance not marked; handle ATTENDANCE_REQUIRED"
    status: completed
  - id: admin-qr-preview-layout
    content: "Restructure attendance-qr preview + present mode: flex viewport layout with zoom controls"
    status: completed
isProject: false
---

# Fix camera, attendance gate, and QR preview

## 1. Fix student camera not opening

**Root cause:** The far-scan edit in [student/src/pages/attendance.tsx](student/src/pages/attendance.tsx) likely broke `Html5Qrcode.start()` in two ways:

- **Hard HD constraints** (`width/height ideal 1920×1080`) often fail on mobile rear cameras → `OverconstrainedError`; the fallback still retries with the same constraints.
- **Large dynamic `qrbox`** (~90% of a 70dvh viewfinder) can exceed the actual video stream size and destabilize html5-qrcode rendering.

Rule 1 (camera disabled until location granted) is already correct via `disabled={!location || scanning}` — keep it.

**Changes in** [student/src/pages/attendance.tsx](student/src/pages/attendance.tsx):

- Add a **progressive camera fallback ladder** when starting the scanner:

```ts
const CAMERA_ATTEMPTS = [
  { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  { facingMode: 'environment' },
  { facingMode: { ideal: 'user' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  { facingMode: 'user' },
];
```

Try each config in order until one succeeds; only then set `scanning` / show errors.

- **Safer scan region:** keep a large viewfinder UI, but use a `qrbox` function capped at ~85% of the viewfinder **and** a sane max (e.g. 480px) so it never overshoots typical mobile stream sizes. Alternatively scan the full frame (no numeric cap on viewfinder height, but cap qrbox math) — far-scan friendly and more reliable.
- **Simplify scanner container CSS:** keep `max-w-3xl` card + tall preview, but use `w-full aspect-square max-h-[70dvh]` and remove aggressive `[&_video]:object-cover` overrides that fight html5-qrcode’s internal layout.
- Keep `#qr-reader` mounted; no getUserMedia probe.

```mermaid
flowchart TD
  tapStart["Tap Start camera"] --> tryRearHd["Try rear HD"]
  tryRearHd -->|fail| tryRearBasic["Try rear basic"]
  tryRearBasic -->|fail| tryFrontHd["Try front HD"]
  tryFrontHd -->|fail| tryFrontBasic["Try front basic"]
  tryRearHd -->|ok| scanning["Live preview"]
  tryRearBasic -->|ok| scanning
  tryFrontHd -->|ok| scanning
  tryFrontBasic -->|ok| scanning
  tryFrontBasic -->|fail| showError["Show camera error"]
```

## 2. Block quiz without today’s attendance (server + student UI)

**Your rule:** always require attendance marked today, even if no session was created.

**Server authority** — add helper in [api/src/lib/attendance.ts](api/src/lib/attendance.ts):

```ts
export async function assertTodayAttendanceMarked(studentId: string) {
  const { start, end } = istDayBounds();
  const record = await prisma.attendanceRecord.findFirst({
    where: { studentId, session: { date: { gte: start, lt: end } }, status: 'present' },
  });
  if (!record) {
    throw new AppError(
      403,
      "Mark today's attendance before starting the quiz.",
      'ATTENDANCE_REQUIRED',
    );
  }
}
```

Call from [api/src/modules/attempts/routes.ts](api/src/modules/attempts/routes.ts) `POST /start/:quizId` **only when creating a new attempt** (skip when returning an existing `in_progress` attempt).

Expose gate state to the student app:

- Add `attendanceMarkedToday: boolean` (and optional `message`) to `GET /api/quizzes/active` in [api/src/modules/quizzes/routes.ts](api/src/modules/quizzes/routes.ts).
- Mirror on `GET /api/students/me/dashboard` in [api/src/modules/students/routes.ts](api/src/modules/students/routes.ts) for the home card.

**Student UI** — [student/src/pages/quiz-list.tsx](student/src/pages/quiz-list.tsx):

- Read `attendanceMarkedToday` from the quizzes response.
- On **Start quiz** (not Resume): if not marked, open a **warning `ConfirmDialog`** (reuse [student/src/components/confirm-dialog.tsx](student/src/components/confirm-dialog.tsx)):
  - Title: e.g. “Attendance required”
  - Body: explain they must scan today’s QR first
  - Primary: “Mark attendance” → navigate to `/attendance`
  - Secondary: “Close”
- Do not open the normal pre-start rules dialog when blocked.
- Still handle API `ATTENDANCE_REQUIRED` as a fallback toast/dialog if state is stale.

**Home page** — [student/src/pages/home.tsx](student/src/pages/home.tsx):

- If quiz is live but attendance not marked, replace/disable “Open quiz” with a button that opens the same warning dialog (or links to attendance).

Resume of `in_progress` attempts stays allowed without re-checking attendance.

## 3. Restructure admin QR preview / present mode

File: [admin/src/pages/admin/attendance-qr.tsx](admin/src/pages/admin/attendance-qr.tsx)

**Problems today:** present mode stacks BrandMark + title + 85vmin QR + copy + count + button in a centered column → vertical overflow; no zoom.

**Regular preview card:** fixed `w-72` preview is small and doesn’t help operators verify the large PNG; no zoom.

**Restructure:**

### Shared QR preview block (normal + present)

Extract local state `qrScale` (default `1`, range ~0.5–2, step 0.1) with **Zoom out / Reset / Zoom in** buttons (lucide `ZoomIn`/`ZoomOut` or +/-).

Wrap the QR `<img>` in a bounded container:

```tsx
<div className="flex min-h-0 flex-1 items-center justify-center overflow-auto">
  <img style={{ transform: `scale(${qrScale})` }} className="max-h-full max-w-full origin-center object-contain ..." />
</div>
```

### Present mode layout

- `fixed inset-0 h-dvh overflow-hidden flex flex-col`
- **Compact header** (smaller brand + session name/time, `shrink-0`)
- **Flex-1 scrollable/zoomable QR area** (`min-h-0`) — QR uses `max-h-full max-w-full object-contain`, not `85vmin` fixed width
- **Compact footer** (`shrink-0`): present count, zoom controls, Exit present mode

### Normal session page

- Keep session metadata + action buttons in the card.
- Replace fixed `w-72` preview with a **bounded preview panel** (`max-h-[min(60vh,28rem)]`, centered, overflow-auto) plus the same zoom controls so admins can inspect the 1024px PNG without it spilling off-screen.

No API changes needed for preview/zoom (presentation only).

## 4. Verification

- Student: allow location → Start camera opens on phone (rear, then fallbacks if needed).
- Student: without today’s attendance record, Start quiz shows warning dialog; API returns `403 ATTENDANCE_REQUIRED`.
- Student: after marking attendance, quiz start works.
- Student: Resume in-progress quiz still works.
- Admin: preview and present mode fit within viewport; zoom in/out works; present mode no longer clips off-screen.

## Out of scope

- No changes to mark/geo/token logic beyond the new quiz gate helper.
- No new npm dependencies.
- Do not edit the plan file.
