---
name: Attendance roster day filter
overview: Align live attendance totals, absent roster, and session CSV/Excel with “registered on or before the session day” (using Student.createdAt, same as reports), and make student portal CTAs/copy follow session markMode (QR vs check-in).
todos:
  - id: roster-helper
    content: Add courseRosterAsOfSessionDate helper; wire into attendanceAdminStatus, loadAbsentStudents, present count, sessionAttendanceExport
    status: completed
  - id: roster-tests
    content: Add/adjust API tests for late registration excluded from counts and session export
    status: completed
  - id: student-labels
    content: Expose markMode on dashboard; update home, history banner, quiz dialog CTAs/icons; optional Scan QR wording on attendance page
    status: completed
  - id: deploy-notes
    content: Add newest-first deploy/CHANGES.md entry for API restart
    status: completed
isProject: false
---

# Attendance day-roster + check-in labels

## Problem

1. **Admin live session / export** treat every non-ghost course student as the roster. Students created *after* the session day still inflate **Total** and **Absent**, and appear in Excel/CSV. Attendance **reports** already exclude pre-registration days via `Student.createdAt` + IST day bounds; live paths do not.
2. **Student portal** `/attendance` already branches on `markMode`, but **home** (and related banners/dialogs) hardcode QR (“Scan attendance QR” / “Scan the QR displayed in the hall…”).

## Rule (locked)

Eligible for a session dated `D` (IST calendar day of `AttendanceSession.date`):

- Non-ghost students in that course with `createdAt < end of IST day D` (registered **on or before** that day).
- Day1 = 101 → total 101; Day2 = those 101 + anyone new on Day2. Matches your example and existing report math (`createdAt: { lt: instant.end }`).

```mermaid
flowchart LR
  sessionDate[Session date D IST]
  roster[Roster createdAt before end of D]
  present[Present marks among roster]
  absent[Absent equals roster minus present]
  export[CSV Excel same roster]
  sessionDate --> roster
  roster --> present
  roster --> absent
  roster --> export
```

## 1. API: day-scoped roster for live session + export

**Primary file:** [api/src/lib/attendance.ts](api/src/lib/attendance.ts)

- Add a small helper (e.g. `courseRosterAsOfSessionDate(courseId, session.date)`) using existing [api/src/lib/ist-date.ts](api/src/lib/ist-date.ts) `istYmd` + `istInstantBounds(...).end`, plus `realStudentWhere`.
- Apply in:
  - `attendanceAdminStatus` — `registeredCount`, `absentCount`, and `loadAbsentStudents` where clause
  - Present count — count present records only for students matching that roster (so Total = Present + Absent)
  - `sessionAttendanceExport` — `findMany` where clause (Excel/CSV on Attendance QR page)
- Pass `session.date` into `loadAbsentStudents` (signature change).
- Leave [api/src/lib/attendance-report.ts](api/src/lib/attendance-report.ts) alone — already correct for program reports / NR days.

**Tests:** Extend or add coverage near [api/src/tests/attendance-report.test.ts](api/src/tests/attendance-report.test.ts) (or a focused attendance lib test) for: late-registered student excluded from status counts + export rows; same-day registrant included.

**Deploy:** Newest-first entry in [deploy/CHANGES.md](deploy/CHANGES.md) — API restart after pull (no migration / env).

## 2. Student portal: mode-aware labels

| Surface | Today | Change |
|---------|--------|--------|
| [student/src/pages/attendance.tsx](student/src/pages/attendance.tsx) | Already `Check in` vs `Scan QR code` | Keep; optional shorten QR CTA to **Scan QR** to match your wording |
| [student/src/pages/home.tsx](student/src/pages/home.tsx) | Always “Scan attendance QR” + `QrCode` | Branch on `markMode`: QR → **Scan QR** (+ QrCode); check-in → **Check in** (+ MapPin) |
| Home / quiz attendance-required dialogs | “Scan the QR displayed in the hall…” | Mode-aware: QR keep hall QR copy; check-in → venue check-in copy |
| [student/src/pages/attendance-history.tsx](student/src/pages/attendance-history.tsx) | Banner always `QrCode` + “Mark attendance” | Use context `markMode` for icon + CTA (**Scan QR** / **Check in**) |

**API for home:** In [api/src/modules/students/routes.ts](api/src/modules/students/routes.ts) dashboard payload, add `markMode: attendanceCtx.markMode` on the `attendance` object (already computed by `studentAttendanceContext`).

**Quiz list:** [student/src/pages/quiz-list.tsx](student/src/pages/quiz-list.tsx) — lightweight `useQuery` on `/api/attendance/context` (or reuse shared key) so the attendance-required dialog can branch on `markMode` without inventing a second source of truth.

## Out of scope

- No Prisma schema / migration change (`createdAt` is the registration timestamp).
- No change to report NR math or admin program-scoping helpers beyond session roster/export.
- No shared packages across apps.
