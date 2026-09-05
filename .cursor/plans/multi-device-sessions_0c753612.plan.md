---
name: multi-device-sessions
overview: Add program-scoped multi-device session toggles (master + per-role) and per-role sign-out buttons, with automatic forced logout when any session policy toggle changes.
todos:
  - id: model-settings
    content: Add multiDeviceMaster/Student/Mentor/Admin settings fields and defaults in api/src/lib/settings.ts and api/src/modules/admin/routes.ts schema
    status: completed
  - id: helpers
    content: Add multi-device policy helpers and per-role sign-out helpers in api/src/lib/auth-sessions.ts
    status: completed
  - id: login-enforcement
    content: Enforce single/multi-device on student register/login, mentor login, and admin login in api/src/modules/auth/routes.ts
    status: completed
  - id: role-signout
    content: Replace /emergency/sign-out-all with /emergency/sign-out-role supporting student/mentor/admin/all and program-scoped revocation in api/src/modules/admin/routes.ts
    status: completed
  - id: settings-change-kick
    content: Sign out affected roles when a Sessions-card setting is changed in PUT /api/admin/settings
    status: completed
  - id: admin-ui
    content: Add toggles and per-role Sign out buttons in admin/src/pages/admin/settings.tsx
    status: completed
  - id: deploy-note
    content: Append deploy/CHANGES.md entry for API restart and admin rebuild
    status: completed
isProject: false
---

# Plan: Program-scoped multi-device sessions and per-role sign-out controls

## Goal
Make session policy programmable per role in every program:
- A master toggle and per-role toggles decide whether a role allows multi-device sessions or one-active-session.
- Per-role **Sign out** buttons on the admin Settings page revoke all sessions for that role in the selected program (students/mentors/course admins only; super admin/chairman rows omitted).
- Any change to the **Sessions** card settings automatically signs out the affected role from all devices in that program.

## Decisions
- Multi-device effective = master toggle AND per-role toggle both ON. Either OFF means single-session for that role.
- "Sign out all" button will be replaced by one button per role: **Sign out all students**, **Sign out all mentors**, **Sign out all course admins**, **Sign out all** (legacy behaviour that signs out all non-global-admins in the program). Super admin and chairman rows are excluded.
- Only Settings in the **Sessions** card trigger forced logout: `nonAdminLoginsFrozen`, `multiDeviceMaster`, `multiDeviceStudent`, `multiDeviceMentor`, `multiDeviceAdmin`. Other settings (campus, dates, etc.) do not.

## Data model changes

### 1. Add settings keys in `api/src/lib/settings.ts`
Add four booleans to `AppSettings` and `DEFAULT_SETTINGS`:
- `multiDeviceMaster`
- `multiDeviceStudent`
- `multiDeviceMentor`
- `multiDeviceAdmin`

Add them to `settingsSchema` in `api/src/modules/admin/routes.ts` (boolean, optional, default false).

### 2. Add helper to read course session policy
`api/src/lib/auth-sessions.ts`:
- Add `multiDeviceEnabledFor(role: 'student' | 'mentor' | 'admin', courseId: string): Promise<boolean>` which reads course settings and returns `(master && roleToggle)`.
- Add `roleAllowsSingleDeviceKick(role, courseId)` to decide whether a new login should revoke the previous session for the same user.

## Server-side session logic changes

### 3. Single-session enforcement on login
Modify three login/registration flows in `api/src/modules/auth/routes.ts`:
- Student register & login (`/register`, `/login` student branch)
- Mentor login (`/login` mentor branch)
- Admin login (`/admin/login`)

For each role, if single-device is active for that role's course, before creating a new session:
1. Revoke the user's existing active sessions except the current one is not yet created; so revoke all active sessions for that user.
2. Bump the user's `sessionVersion` so old JWTs die.
3. Create the new session and return the new token.

For admin/super admin multi-device: only `admin`/`super_admin` login is already allowed to multi-device. If the master toggle is off, the same single-device rule applies to admin sessions as well. Because chairman/super admin have no `courseId`, use the program scope from the login route context (admin login is portal-wide and has no courseId in token; decide by looking at whether the actor's account has `courseId` for course admins, or for global admins use the current role default?). The spec says: "only Super Admin and Admin can multi login to devices. Other users must be single session only." That means the multi-device toggle applies only to admin/super admin. Mentors and students are always single session unless their per-role toggle is on. So the master toggle for "all users" means if master is ON, student/mentor/admin can all be multi-device if their per-role toggle is ON. If master is OFF, no role is multi-device.

Use the courseId for the user to determine the policy:
- For student: `student.courseId`
- For mentor: `mentor.group.courseId`
- For course admin: `admin.courseId`
- For global admin/super admin/chairman: no courseId, so cannot read a course-specific policy. The requirement says Super Admin and Admin can multi-login. For global admins, default to `multiDeviceMaster && multiDeviceAdmin` (they can be multi-device if the master + admin toggle is on). When they trigger a single-session kick, there is no course scope to revoke other global admins from.

This means for global admins, sign-out by role only affects their own sessions (since they are excluded from program-scoped sign-out). Sign-out-all already excludes global admins. We will leave global-admin sign-out to their own password change / deactivation.

### 4. Per-role sign-out endpoint
Replace `POST /api/admin/emergency/sign-out-all` with a generic role-based endpoint:

`POST /api/admin/emergency/sign-out-role`
Body: `{ role: 'student' | 'mentor' | 'admin' | 'all', password: string, freezeLogins?: boolean }`

Scope: `requireProgramScope()`.
- `role === 'student'` → revoke all active sessions of students in scope course, bump their `sessionVersion`.
- `role === 'mentor'` → revoke all active sessions of mentors whose group belongs to scope course, bump their `sessionVersion`.
- `role === 'admin'` → revoke all active sessions of course admins assigned to scope course, bump their `sessionVersion`.
- `role === 'all'` → revoke all of the above plus the calling admin's other devices; keep the current session. Re-issue a new token for the current device so only it stays valid. (This is the behaviour already implemented.)

Global admins (super_admin, chairman) are never included. The acting admin's other devices are only kicked when `role === 'all'`. For individual role sign-outs, the acting admin remains logged in (and their other devices remain logged in too, unless their own role is affected by `role === 'admin'` and they are a course admin).

### 5. Setting-changed kick
After a successful `PUT /api/admin/settings` (the full save endpoint), inspect the diff between the saved form and the previous snapshot. If any of the five session keys changed (`nonAdminLoginsFrozen`, `multiDeviceMaster`, `multiDeviceStudent`, `multiDeviceMentor`, `multiDeviceAdmin`), sign out the affected role(s) from the program:
- `nonAdminLoginsFrozen` or `multiDeviceStudent` changed → sign out students
- `multiDeviceMentor` changed → sign out mentors
- `multiDeviceAdmin` changed → sign out course admins
- `multiDeviceMaster` changed → sign out all three roles

We cannot sign out global admins from the program scope, so their sessions remain.

Implement this as a helper `signOutRolesForCourse(courseId, roles[])` that revokes and bumps sessions in one transaction per role.

### 6. Keep existing password/reset/deactivation kicks
Leave password change, reset, deactivation, and delete flows unchanged. They already revoke sessions and bump versions for the individual user.

## Admin UI changes

### 7. Replace single Sign out all button in `admin/src/pages/admin/settings.tsx`
In the Sessions card, replace the single "Sign out all" button with a group of buttons:
- **Sign out all students**
- **Sign out all mentors**
- **Sign out all admins**
- **Sign out all in this course** (the original all-but-me button, keeps this device alive)

Each button opens a password confirmation dialog (reuse the existing `ConfirmDialog` or create one per action). The confirmation message states the role and program scope. Only the "all in this course" button re-issues a token for the current device; the per-role buttons just show success toast.

### 8. Add toggles in the Sessions card
Add after the freeze-logins switch:
- **Master: allow multi-device sessions** (for all users)
- **Students can use multiple devices**
- **Mentors can use multiple devices**
- **Course admins can use multiple devices**

Each switch updates the form state. Because these are part of the existing save form, they will be saved via `PUT /api/admin/settings` and trigger the setting-changed kick.

Add a helper text explaining: "Both the master and the role toggle must be ON for that role to allow multi-device sessions."

### 9. Type and form updates
Update `Settings` type, `SettingsForm`, `toForm`, and the save payload in `admin/src/pages/admin/settings.tsx` to include the four new booleans.

## Deployment note
Append to `deploy/CHANGES.md` with API restart and admin rebuild steps because this changes `api/src/modules/admin/routes.ts`, `api/src/modules/auth/routes.ts`, and `admin/src/pages/admin/settings.tsx`.

## Test checklist
1. With master OFF, log in as student on Device A, then Device B → Device A gets kicked.
2. With master ON, student OFF, same scenario → Device A stays.
3. With master ON, student ON, student can stay on two devices.
4. Per-role sign-out buttons work from super admin (with scope filter) and course admin (locked to their course).
5. Changing the multi-device toggle saves and kicks the relevant role.
6. Super admin/chairman sessions are never affected by program-scoped sign-out.
