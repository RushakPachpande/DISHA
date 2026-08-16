---
name: Admin profile and admins
overview: Add API + admin UI for changing the signed-in admin password (Profile page) and for listing/creating/deactivating admins (Admins page under System nav next to Settings).
todos:
  - id: api-admin-account
    content: Add admin account password + admins list/create/patch routes in api/src/modules/admin/routes.ts
    status: completed
  - id: ui-pages-nav
    content: Add ProfilePage and AdminsPage; wire App.tsx routes and System nav
    status: completed
  - id: verify
    content: Typecheck api + admin; confirm no leftover listeners on 3001/5173/5174
    status: completed
isProject: false
---

# Admin Profile + Admins pages

No password-change or admin CRUD exists today. Admins are seed-only; Settings is geofence/capacity only. Build server-owned endpoints under `/api/admin`, then two admin pages.

## API ([`api/src/modules/admin/routes.ts`](api/src/modules/admin/routes.ts))

All routes: `requireAuth` + `requireAdmin`. Validate with Zod. Never return `passwordHash`.

**Change own password** — `POST /api/admin/account/password`

- Body: `currentPassword`, `newPassword` (min 8), `confirmPassword` (must match)
- Verify `currentPassword` with bcrypt against `req.auth.sub`
- Update `passwordHash`, `sessionVersion: { increment: 1 }`
- Call existing [`revokeAdminSessions`](api/src/lib/auth-sessions.ts) so other devices are kicked
- Response `{ ok: true }` — client must log out and re-login (JWT `sessionVersion` no longer matches)

**List admins** — `GET /api/admin/admins`

- Return `{ admins: [{ id, email, name, isActive, lastLoginAt, createdAt }] }` ordered by name/email

**Create admin** — `POST /api/admin/admins`

- Body: `name`, `email` (normalized lower/trim), `password` (min 8), `confirmPassword`
- 409 if email already exists
- bcrypt hash (cost 10), create active `AdminUser`
- Return created admin (no hash)

**Deactivate / reactivate** — `PATCH /api/admin/admins/:id`

- Body: `{ isActive: boolean }`
- Block deactivating **yourself**
- Block deactivating the **last remaining active** admin
- On deactivate: bump `sessionVersion` + `revokeAdminSessions(id)`

No schema/migration changes (`AdminUser` already has the fields).

## Admin UI

### Nav ([`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx))

Under **System**, after Settings:

- `/admin/admins` — **Admins** (Users/Shield icon)
- `/admin/profile` — **Profile** (UserCircle icon)

### Routes ([`admin/src/App.tsx`](admin/src/App.tsx))

Lazy-load and register:

- `path="profile"` → `ProfilePage`
- `path="admins"` → `AdminsPage`

### Profile ([`admin/src/pages/admin/profile.tsx`](admin/src/pages/admin/profile.tsx) — new)

- Show read-only name + email from `useAuth().user`
- Form: current password, new password, confirm — reuse [`PasswordInput`](admin/src/components/password-input.tsx) + [`PasswordRequirements`](admin/src/components/password-requirements.tsx)
- On success: toast, `logout()`, navigate to `/admin/login`

### Admins ([`admin/src/pages/admin/admins.tsx`](admin/src/pages/admin/admins.tsx) — new)

Match Specializations/Students patterns (`PageHeader`, table, dialog/sheet, React Query, toast):

- Table of admins (name, email, status, last login)
- **Create admin** dialog: name, email, password, confirm
- Activate/Deactivate with [`ConfirmDialog`](admin/src/components/confirm-dialog.tsx); disable deactivate for the current user row

```mermaid
flowchart LR
  profileUi[ProfilePage]
  adminsUi[AdminsPage]
  api["/api/admin"]
  db[(AdminUser)]
  profileUi -->|"POST /account/password"| api
  adminsUi -->|"GET/POST /admins PATCH /admins/:id"| api
  api --> db
```

## Out of scope

- Editing admin name/email
- Hard-delete admins
- Nested Settings submenu (flat System siblings, same group as Settings)
- Student password flows (unchanged)
