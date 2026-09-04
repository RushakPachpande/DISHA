---
name: Filter UX admin polish
overview: Fix program-filter UX (Reset flash, badge placement, chairman empty options), split Admins page sections, sticky settings save, hide lone period labels on student leaderboard, unify password hints under confirm, and verify multi-device attendance still works under course scope.
todos:
  - id: filter-ux
    content: Fix Reset Apply flash; badge above selects; badge typography/width
    status: completed
  - id: chairman-colleges
    content: Allow chairman on GET /api/colleges/all
    status: completed
  - id: admins-sections
    content: Split Course admins vs Super admins sections; verify course reassignment
    status: completed
  - id: settings-sticky
    content: Dirty tracking + sticky bottom Save on settings
    status: completed
  - id: lb-period-label
    content: Hide lone Today/Overall label when only one period enabled
    status: completed
  - id: attendance-verify
    content: Verify multi-device QR under course scope; fix regressions if any
    status: completed
  - id: password-hints
    content: Move PasswordRequirements under confirm on all admin/student forms
    status: completed
  - id: deploy-changes
    content: Update deploy/CHANGES.md; typecheck touched apps
    status: completed
isProject: false
---

# Program filter, Admins, settings, leaderboard & password polish

## 1. Program filter bar ([`admin/src/lib/program-filter.tsx`](admin/src/lib/program-filter.tsx))

**Reset flashes Apply:** Context exposes `pending: pending || filterTransitioning`. Reset calls `clearFilter()` which sets `filterTransitioning` → Apply replaces Reset for the invalidate window. Fix: keep UI `pending` as **draft-diff only** for Apply visibility; disable Apply/Reset while `filterTransitioning` without swapping to Apply. Do not treat transition as dirty.

**Badge above selects:** Reorder `ProgramFilterBar` to:

1. Applied-summary badge (top, full width) — when applied filter exists  
2. College select  
3. Course select  
4. Apply (only when draft ≠ applied)  
5. Reset (when applied filter exists; not during flash)

Tighten badge styling: slightly larger text (`text-sm`), `w-fit` / `max-w-full` (not stretched full sidebar width), lighter border/bg so the green strip is not a long bar. Align selects to full sidebar width consistently.

## 2. Chairman filter options empty

Root cause: [`GET /api/colleges/all`](api/src/modules/colleges/routes.ts) uses `requireAdmin` (admin + super_admin only). Chairman gets 403 → empty colleges in [`program-scope.tsx`](admin/src/lib/program-scope.tsx).

Fix: change that read route to `requireAdminOrChairman`. Leave college/course mutations on `requireSuperAdmin`. Confirm chairman still only sees filter on Dashboard / Leaderboards / Reports ([`layout.tsx`](admin/src/pages/admin/layout.tsx)).

## 3. Admins page sections ([`admin/src/pages/admin/admins.tsx`](admin/src/pages/admin/admins.tsx))

- Split list into **Course admins** (role `admin`) first, then **Super admins** (role `super_admin`) with clear section headings.
- Keep create/edit: course assignment required for college admin; Super Admin can change assigned course on edit (already supported — verify PATCH still works; no unique one-admin-per-course constraint).
- Move `PasswordRequirements` to immediately under confirm password (before Role / college fields) — see §7.

## 4. Settings sticky save ([`admin/src/pages/admin/settings.tsx`](admin/src/pages/admin/settings.tsx))

- Track dirty state vs last-loaded / last-saved settings snapshot.
- When dirty: fixed/sticky bottom bar with **Save changes** (and optional subtle “Unsaved changes” text).
- When reverted to saved snapshot or after successful save: hide the bar.
- Policy PDF immediate upload stays as today (not part of dirty snapshot unless already in form state).

## 5. Student leaderboard period UI ([`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx))

Today when only one of Today/Overall is enabled, a static muted label still shows (`Today` or `Overall`). Change: if `!showPeriodToggle`, render **nothing** for the period control (no lone label). Keep auto-selecting the only enabled period in effects. Same behavior for mentor view in this page if shared.

## 6. Attendance projector + other admin devices

Multi-token QR already supports hall + volunteer phones ([`api/src/lib/attendance.ts`](api/src/lib/attendance.ts) `addSessionQrToken` / `issueAttendanceQrDisplay`). Plan action:

- Smoke-verify under course-scoped activate: projector Activate → Present; second admin Show QR on same session; both tokens mark; Rotate/Deactivate still global.
- Fix any regression found with `requireProgramScope` / course boundary that blocks second-device Show QR.
- No new kiosk product; keep existing Present popup + per-browser storage.

## 7. Password hints under confirm (admin + student)

Place `PasswordRequirements` directly under the confirm-password field (after confirm error), before any later form fields (role, checkboxes, etc.).

Files to align:

- Admin: [`admins.tsx`](admin/src/pages/admin/admins.tsx) (create sheet — currently after role/course), [`mentors.tsx`](admin/src/pages/admin/mentors.tsx), [`chairmen.tsx`](admin/src/pages/admin/chairmen.tsx), [`profile.tsx`](admin/src/pages/admin/profile.tsx), [`admin-change-password.tsx`](admin/src/pages/admin-change-password.tsx), [`reset-password-dialog.tsx`](admin/src/components/reset-password-dialog.tsx) (already close; verify)
- Student: [`change-password.tsx`](student/src/pages/change-password.tsx), [`mentor-profile.tsx`](student/src/pages/mentor-profile.tsx); [`register.tsx`](student/src/pages/register.tsx) already under confirm — leave unless order wrong vs error text

## 8. Deploy note

Append [`deploy/CHANGES.md`](deploy/CHANGES.md) for API change (`/api/colleges/all` → chairman allowed) + admin/student rebuilds.

## Out of scope

- Changing multi-filter page set (Assessments stays scope selector for chairman).
- Promoting college admin ↔ super_admin via role edit.
- Redesigning attendance as a dedicated projector appliance.
