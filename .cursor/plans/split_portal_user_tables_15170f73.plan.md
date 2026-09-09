---
name: Split portal user tables
overview: Split non-student identities from one `admin_users` table into role-specific tables (`admin_users`, `mentor_users`, `hod_users`, `chairman_users`), migrate existing rows with preserved UUIDs and passwords, retarget AuthSession FKs, and keep API/JWT/frontend contracts unchanged.
todos:
  - id: schema-migration
    content: "Update schema.prisma + new append-only migration: create mentor/hod/chairman tables, copy with same ids, remap auth_sessions FKs, trim admin_users, email uniqueness triggers"
    status: completed
  - id: portal-identity
    content: Add portal-identity helpers (by email/id, assertEmailAvailable, actor mapping) and refactor portal-actor/auth middleware/socket
    status: completed
  - id: auth-sessions-routes
    content: Wire AuthSession multi-FK + auth login/refresh/me/password to role tables
    status: completed
  - id: admin-crud-callers
    content: Update admin CRUD, groups, delete-college, program-scope, seeds, student email checks
    status: completed
  - id: deploy-verify
    content: Add deploy/CHANGES.md entry; run npm run verify and fix regressions
    status: completed
isProject: false
---

# Split portal users into role tables

## Decisions (locked)

- Keep [`admin_users`](api/prisma/schema.prisma) for **admin** + **super_admin** only (retain `role` column).
- New tables: `mentor_users`, `hod_users`, `chairman_users`.
- Preserve existing UUIDs on copy.
- AuthSession uses **multiple nullable FKs** with a check that exactly one subject is set (student or one portal role).
- Historical action FKs (`marked_by_admin_id`, `issued_by_admin_id`, `disqualified_by_admin_id`) stay on **admin_users** only.
- Global unique **login email** across students + all four portal tables (app helper + Postgres triggers).

## Target schema

```mermaid
erDiagram
  AdminUser ||--o{ AuthSession : admin_user_id
  MentorUser ||--o{ AuthSession : mentor_user_id
  HodUser ||--o{ AuthSession : hod_user_id
  ChairmanUser ||--o{ AuthSession : chairman_user_id
  Student ||--o{ AuthSession : student_id
  MentorUser ||--o| Group : group_id
  AdminUser }o--o| Course : course_id
  HodUser }o--o| Course : course_id
  AdminUser ||--o{ AttendanceRecord : marked_by
  AdminUser ||--o{ AttendanceQrToken : issued_by
  AdminUser ||--o{ QuizAttempt : disqualified_by
```

### `admin_users` (trimmed)

Keep identity/auth fields; **remove `groupId`** (mentors leave). Keep `courseId` for course-scoped admins. Constrain `role` to `admin | super_admin` (CHECK). Keep attendance/QR/quiz relations.

### `mentor_users`

Same auth fields as today (`email`, `password_hash`, `name`, `is_active`, `must_change_password`, `session_version`, `last_login_at`, timestamps). Unique nullable `group_id` → `groups`. No `role` column (implied `mentor`).

### `hod_users`

Same auth fields + required/nullable `course_id` → `courses` (match today’s HOD assignment pattern). No `role` column (implied `hod`).

### `chairman_users`

Same auth fields only (no `group_id` / `course_id`). No `role` column (implied `chairman`).

### `auth_sessions`

Add nullable FKs: `mentor_user_id`, `hod_user_id`, `chairman_user_id` (keep `admin_user_id`, `student_id`). Add CHECK: exactly one of the five subject FKs is non-null. Indexes on each FK.

## Data migration (single new Prisma migration)

Append-only migration under [`api/prisma/migrations/`](api/prisma/migrations/) (immutable-migrations rule). Ordered SQL:

1. Create three new tables + indexes/uniques/FKs.
2. **Copy** rows from `admin_users` by role, **same `id`**, same `password_hash` / email / flags:
   - `role = mentor` → `mentor_users` (incl. `group_id`)
   - `role = hod` → `hod_users` (incl. `course_id`)
   - `role = chairman` → `chairman_users`
3. Remap sessions: for each moved id, set the matching new FK and **null** `admin_user_id`.
4. Delete migrated rows from `admin_users` (only mentor/hod/chairman).
5. Drop `admin_users.group_id` (+ FK/unique).
6. Add CHECK on `admin_users.role IN ('admin','super_admin')`.
7. Add AuthSession subject CHECK + indexes.
8. Install **email uniqueness triggers** on `students`, `admin_users`, `mentor_users`, `hod_users`, `chairman_users` (normalized lower(trim(email))) so inserts/updates fail if the email exists in any other identity table. Fail migration if pre-existing cross-table email collisions exist (abort with clear message).

No frontend/env changes required for the migration itself.

## Backend wiring (API only — frontends unchanged)

Keep JWT claims and public user DTOs identical (`id`, `email`, `name`, `role`, group/course fields). Role comes from table membership (+ `admin_users.role` for admin vs super_admin).

### Identity resolution helper

Add something like [`api/src/lib/portal-identity.ts`](api/src/lib/portal-identity.ts):

- `findPortalUserByEmail(email)` — probe tables in login order (admin → chairman → hod for portal login; mentor for student login path).
- `findPortalUserById(id, roleHint?)` — load by id from the correct table.
- `assertEmailAvailable(email, { exclude? })` — check all five identity tables (students + portal).
- `toPortalActor(...)` — normalize row → existing `PortalActor` shape (role injected).

Refactor [`portal-actor.ts`](api/src/lib/portal-actor.ts), [`middleware/auth.ts`](api/src/middleware/auth.ts), [`socket/auth.ts`](api/src/socket/auth.ts) to resolve via role/table instead of always `prisma.adminUser`.

### Auth sessions

Update [`auth-sessions.ts`](api/src/lib/auth-sessions.ts) `createAuthSession` / revoke / program sign-out / rotate to set and query the correct subject FK (`adminUserId` | `mentorUserId` | `hodUserId` | `chairmanUserId` | `studentId`). Session↔JWT `sub` matching uses the same preserved id.

### Auth routes

[`api/src/modules/auth/routes.ts`](api/src/modules/auth/routes.ts):

- Portal login: lookup admin / chairman / hod tables (not mentors).
- Student login mentor fallback: `mentor_users` only.
- Refresh / `/me` / password change: load from correct table using session FK + role.

### Admin CRUD

[`api/src/modules/admin/routes.ts`](api/src/modules/admin/routes.ts): create/list/patch/password/delete write to the correct model by requested role; responses still return `{ id, email, name, role, ... }`. Call `assertEmailAvailable` on create/email change (also student create/register paths in [`students/routes.ts`](api/src/modules/students/routes.ts) and auth register).

### Other call sites

Update remaining `prisma.adminUser` usages that assumed mentors/hods/chairmen live there: [`program-scope.ts`](api/src/lib/program-scope.ts), [`groups/routes.ts`](api/src/modules/groups/routes.ts) (clear mentor `groupId` on `mentor_users`), [`delete-college.ts`](api/src/lib/delete-college.ts), seeds ([`seed-disha.ts`](api/prisma/seed-disha.ts) etc.), verify-admin-password (admins only).

Keep `AdminRole` Prisma enum values for JWT/DTO typing; only `admin_users` rows use `admin`/`super_admin`. Mentors/HODs/chairmen get role as a constant in code.

## Compatibility surface (no frontend work)

| Surface | Behavior after change |
|--------|------------------------|
| `POST /api/auth/admin/login` | Same body/response; same email/password |
| `POST /api/auth/login` (mentor) | Same; mentor row in `mentor_users` |
| `GET /api/auth/me` / refresh cookies | Same DTO + audiences |
| `/api/admin/admins` | Same JSON shape; server routes to correct tables |
| Admin/student SPAs | No changes |

## Deploy notes

After implementation, add a newest-first entry to [`deploy/CHANGES.md`](deploy/CHANGES.md): `prisma migrate deploy` + API restart (no frontend rebuild if API contracts hold).

## Validation

This is large/cross-cutting → run `npm run verify` (or at least `npm run check` + API tests) after implementation. Smoke: login as admin, super_admin, mentor, hod, chairman with existing credentials; refresh; mentor group actions; admin CRUD create one of each role; duplicate email rejected against student.