---
name: Mentor role portal
overview: Add a 1:1 mentor role in the admin app. Mentors get a dashboard, activity evaluation (draft/submit/lock, including combined individual+group), a configurable Daily Mentor Dashboard, a read-only group student list, and the student-style full leaderboard with drill-down limited to their group.
todos:
  - id: schema-auth
    content: Prisma AdminRole, unique mentor groupId, evaluation/draft models, combined activity type, daily dashboard fields/submissions, audit log; JWT role; login/refresh/me
    status: completed
  - id: admin-mentor-crud
    content: "Admin CRUD for mentors: create with required group, reassign (admin only), activate/deactivate; last-admin counts only role=admin; audit mapping changes"
    status: completed
  - id: mentor-shell
    content: Same login form detects role from credentials; mentor nav (Dashboard, Students, Activities, Daily Dashboard, Leaderboard, Profile); route guards
    status: completed
  - id: mentor-home
    content: Mentor home — welcome, assigned group, member count, pending/completed evaluations, today's daily submission status
    status: completed
  - id: students-readonly
    content: Read-only student list/detail for the assigned group only; no create/import/edit/deactivate
    status: completed
  - id: activities-eval
    content: Activity type both + split max marks; mentor draft/submit/lock per group; only submitted marks hit the score ledger; admin unlock/correct with audit
    status: completed
  - id: daily-dashboard
    content: Configurable Daily Mentor Dashboard fields + one submission per group per day (draft/submit/lock, history, admin reopen)
    status: completed
  - id: leaderboard
    content: Student-style full individual/group boards; score-breakdown only for assigned group/students; mentors do not bypass visibility flags
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for migration, API restart, admin rebuild
    status: completed
isProject: false
---

# Mentor module (PRD 1.0)

Source of truth: **Mentor Module PRD v1.0**, plus two confirmed extras: a **read-only Students list** for the assigned group, and a **student-portal leaderboard** (full board visible; detailed scores only for the assigned group).

Mentors live in the **admin app** (port 5174). Same login page, no self-registration, no student-app mentor UI. `POST /api/auth/admin/login` returns `role: 'admin' | 'mentor'` from the stored account.

**Dropped from the earlier draft (not in the PRD):** mentors creating student-facing reflections, and mentors reviewing student reflection answers. Existing admin **student** reflections stay unchanged (global, students attempt them, AI + manual review).

```mermaid
flowchart TB
  login[Same admin login]
  dash[Mentor dashboard]
  acts[Activity evaluation]
  daily[Daily mentor dashboard]
  lb[Student-style leaderboard]
  students[Read-only group students]
  engine[Existing scoring engine]
  login --> dash
  dash --> acts
  dash --> daily
  dash --> lb
  dash --> students
  acts -->|"submitted marks only"| engine
  engine --> lb
```

## Identity and 1:1 mapping

Keep mentors on [`AdminUser`](api/prisma/schema.prisma) (password, sessions, cookie `induction_rt_admin`):

- Enum `AdminRole`: `admin` | `mentor` (default `admin`)
- `AdminUser.groupId` optional **unique** FK → `Group` (admins stay `NULL`)
- Mentor **cannot** select or change group. Only admin/backend assigns or reassigns. Audit every mapping change.

Creating a mentor requires a group with no mentor. Last-active-admin protection counts only `role = admin`.

JWT: keep `typ: 'admin'` (admin refresh family). Set `role` to the real account role. Leaderboard visibility bypass in [`api/src/modules/leaderboards/routes.ts`](api/src/modules/leaderboards/routes.ts) must use `role === 'admin'`, not `typ === 'admin'`, so mentors follow the same visibility flags as students.

Auth payload: `{ id, email, name, role, groupId, groupName }`. [`admin/src/lib/auth.tsx`](admin/src/lib/auth.tsx) and [`admin/src/lib/api.ts`](admin/src/lib/api.ts) accept `admin` and `mentor`.

Helpers: `requireStaff = requireRoles('admin', 'mentor')`; `loadPortalActor(req)` loads the user + `groupId` and 403s a mentor with no group on scoped actions.

## Admin: mentor accounts

Extend [`api/src/modules/admin/routes.ts`](api/src/modules/admin/routes.ts) and [`admin/src/pages/admin/admins.tsx`](admin/src/pages/admin/admins.tsx):

- Tabs/filter: Administrators / Mentors
- Create: name, email, password, role; mentor requires a free group
- Patch: `isActive`; mentor `groupId` (admin only, unique check)
- Role immutable after create
- Mentors cannot open `/admin/admins`

## Mentor shell

Same form on [`admin/src/pages/admin-login.tsx`](admin/src/pages/admin-login.tsx) — no role dropdown. Copy: sign in with admin or mentor credentials. After login, `user.role` drives the shell.

Mentor nav in [`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx):

- Dashboard (home)
- Students (read-only)
- Activity Evaluation
- Daily Mentor Dashboard
- Leaderboard
- Profile / Logout

Hide admin modules (quizzes, attendance, groups, reports, settings, admins, etc.). `RequireRole` on routes. `/admin` for mentors is the mentor home, not the admin occupancy dashboard.

## Mentor home

PRD layout: welcome name, assigned group, member count; today’s / upcoming activities; pending vs completed evaluations; today’s daily-dashboard status; links into leaderboard. Students in the group are listed on the Students page, not selected by the mentor.

## 1. Students (read-only, extra vs PRD)

[`GET /api/students`](api/src/modules/students/routes.ts) and `GET /:id` (+ history) become `requireStaff`. Mentors are forced to their `groupId`. Mutations stay `requireAdmin`.

UI: [`admin/src/pages/admin/students.tsx`](admin/src/pages/admin/students.tsx) / student-detail with create, import, bulk, edit, deactivate, and group-move hidden.

## 2. Activity evaluation

Admin still **creates** activities. Mentors only evaluate their group. Marks never go to the leaderboard until **submit**. The existing scoring engine in [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts) stays the calculator — the mentor module does not recompute ranks.

### Activity model changes

Today [`Activity.type`](api/prisma/schema.prisma) is `individual | group` with a single `maxMarks`, and an activity cannot hold both score tables.

Add type `both` (Individual + Group). Split caps:

- `maxIndividualMarks` (required for `individual` and `both`)
- `maxGroupMarks` (required for `group` and `both`)

Migrate existing rows from `maxMarks`. Admin create/edit in [`admin/src/pages/admin/activities.tsx`](admin/src/pages/admin/activities.tsx) collects the relevant max fields.

**Applicable groups:** join table `ActivityGroup`. Empty set = all groups. A mentor sees an activity only if it applies to their group. Assigned mentor is derived from the 1:1 mapping, not stored on the activity.

For `both`, store group marks once on the group and individual marks per student. Do **not** multiply group marks by member count. Scoring engine already adds group marks only to the group total and individual marks only to the student — keep that.

### Draft / submit / lock

New evaluation records (PRD §20), not drafts on the live ledger:

- `ActivityEvaluation`: `activityId`, `groupId`, `mentorId`, `status` (`draft` | `submitted`), timestamps
- Individual lines + optional group line (for `group` / `both`)

Flow: save draft (incomplete OK) → submit (validate marks `0..max`, then **upsert** [`IndividualActivityScore`](api/prisma/schema.prisma) / [`GroupActivityScore`](api/prisma/schema.prisma)) → locked for the mentor.

- Mentor cannot edit submitted marks (`403`)
- Admin can **unlock** (mentor may draft/submit again; ledger keeps last submitted until re-submit) or **correct** via existing admin score APIs
- Admin create / delete / import / Excel stay `requireAdmin`
- Incomplete drafts never affect leaderboards

Mentor UI: activity list (today/upcoming, pending, completed) → evaluation form for their group only → Save draft / Submit. Hide create/import/delete.

Admin activity-detail: show per-group evaluation status; Unlock; existing mark editor remains the correction path.

### Scoring engine (unchanged rules)

```
Quiz scores + submitted individual activity marks → individual total
Member individuals + submitted group activity marks (once) → group total
```

Treasure Hunt example: group +45, Rahul +8; never `45 × 8`.

## 3. Daily Mentor Dashboard (not student reflections)

Mentor submits a **daily update about their group**. Students do not see or attempt this. Separate from [`Reflection`](api/prisma/schema.prisma).

Questions are **not hardcoded**. Configurable field catalog so fields can be added later without a schema rewrite (PRD §10–12):

- `MentorDashboardField`: label, type (`text` | `rating` | `number` | `dropdown`), required, options, order, active
- `MentorDashboardSubmission`: mentorId, groupId, **date** (IST), status `draft` | `submitted`, unique `(groupId, date)`
- `MentorDashboardResponse`: submissionId, fieldId, value

Rules: one submission per group per day; draft then lock on submit; mentor can view history but cannot overwrite other dates; admin can reopen/edit. Opening the tab binds mentor, group, and today — no group picker.

**v1 fields:** admin CRUD page for fields (under admin Management). Seed one required long-text field (“Daily group observation”) so mentors can submit on day one. Add ratings/dropdowns later without new tables.

Admin can view all groups’ daily submissions; mentors only their own.

## 4. Leaderboard

Mentors see the **same board students see** — full individual and group lists, Daily vs Overall tabs — via a page modeled on [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx) (duplicate needed arena bits into admin; no cross-app import). Admins keep [`admin/src/pages/admin/leaderboards.tsx`](admin/src/pages/admin/leaderboards.tsx).

- Mentors **cannot** edit scores
- Row click / score-breakdown (`/api/students/:id/history`, `/api/groups/:id/history`) only if that student/group is the mentor’s assignment; otherwise show the row but block drill-down
- Mentors do **not** bypass quiz visibility flags

## 5. Profile / password

[`POST /api/admin/account/password`](api/src/modules/admin/routes.ts) → `requireStaff`.

## Audit

`AuditEvent`: actorId, role, action, entityType, entityId, metadata JSON, createdAt.

Log: mentor login; group mapping changes; evaluation submit / admin unlock / admin mark correction; daily submit / reopen.

Every submitted activity mark remains traceable: activity → date → mentor → student or group → marks (evaluation + ledger rows).

## Permissions (PRD §18)

- Mentor: assigned group only; evaluate (draft/submit); daily dashboard; view full leaderboard; read-only students; profile. Cannot change group, create activities, create dashboard questions, or edit locked submissions.
- Admin: all of the above for every group; create activities and dashboard fields; unlock/correct; manage mentor accounts and mapping.

## Out of scope

- Mentor UI in the student app
- Mentors creating activities, quizzes, attendance, or groups
- Student-facing reflections created by mentors
- Mentor review of student reflection answers
- Many-to-many mentor–group
- Changing an account’s role after create
- Mentors changing scoring rules or leaderboard math

## Deploy

New Prisma migration + API restart + admin rebuild. Append [`deploy/CHANGES.md`](deploy/CHANGES.md). No new env vars. Student rebuild not required unless `/active` reflections are touched (they should not be).
