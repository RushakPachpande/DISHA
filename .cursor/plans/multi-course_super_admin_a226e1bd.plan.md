---
name: Multi-course Super Admin
overview: Add Super Admin + course-scoped Admins, expand per-course leaderboard visibility toggles, enhance Super Admin/Chairman multi-select filters, seed IBMR/IIBR/IPS college–course pairs, and merge the quiz Disqualify feature into `multi-college`.
todos:
  - id: schema-roles-scope
    content: "Migration: AdminRole.super_admin, AdminUser.courseId; wire JWT/middleware/portal-actor"
    status: completed
  - id: leaderboard-toggles
    content: Add 6 leaderboard settings + cascade; gate student/mentor UI and leaderboard API
    status: completed
  - id: seed-catalog
    content: Seed IBMR/IIBR/IPS colleges+courses; PGDM specializations; default course settings
    status: completed
  - id: super-admin-crud
    content: Super Admin admin assignment + college/course catalog; scoped admin lock; write-scope dropdowns
    status: completed
  - id: multi-filters
    content: College-first multi-select filters for Super Admin/Chairman on Dashboard, Leaderboard, Reports
    status: completed
  - id: disqualify-merge
    content: Merge disqualification branch; scope-aware admin toggle; scoring exclusion; deploy/CHANGES.md
    status: completed
isProject: false
---

# Multi-course Super Admin, Leaderboard Toggles & Disqualify

## Locked decisions

- **Admin ↔ one Course** (many admins per course). Admin cannot see other courses until reassigned.
- **Super Admin** = full power; every mutation requires an explicit college + course selection (dropdowns driven by Super-Admin-managed catalog).
- **Existing `admin` users** stay unconstrained (no `courseId`) until you delete them.
- **Chairman** = view-only; multi-select filters on Dashboard + Leaderboard + Reports only; no CRUD.
- **Registration** = Super Admin configures college–course pairs (+ specializations). Seed IBMR/IIBR/IPS as specified; keep existing PGDM specializations on PGDM courses only.
- **Filter UX** = College first, then Course (courses = union for selected colleges). Selecting a course name offered by multiple colleges (e.g. PGDM) **auto-selects those colleges**; user may deselect to one college.
- **Leaderboard** = keep **Show Ranks** parent; add Individual/Group + Today/Overall toggles; two-way cascade; per-course.
- **Disqualify** = cherry-pick/merge [`disqualification`](quiz_disqualify_responses_37e6b1f6.plan.md) (`5192299`); college Admin within course; Super Admin any course.

---

## Architecture

```mermaid
flowchart TB
  subgraph roles [Admin portal roles]
    SA[super_admin]
    CA["admin + courseId"]
    LEG["admin courseId=null legacy"]
    CH[chairman]
  end
  subgraph scope [Program scope]
    Single[Single college+course]
    Multi[Multi-select collegeIds + courseIds]
    Locked[Locked to assigned course]
  end
  SA -->|mutations| Single
  SA -->|Dashboard Leaderboard Reports| Multi
  CA --> Locked
  LEG -->|temp| Single
  CH --> Multi
```

---

## 0. Leaderboard visibility toggles

**Settings** in [`api/src/lib/settings.ts`](api/src/lib/settings.ts) (per `CourseProgramSetting`):

| Key | UI label |
|-----|----------|
| `studentLeaderboardEnabled` | Show Ranks page (existing parent) |
| `studentIndividualLeaderboardEnabled` | Show Individual Leaderboard |
| `studentIndividualTodayEnabled` | Show Today in Individual |
| `studentIndividualOverallEnabled` | Show Overall in Individual |
| `studentGroupLeaderboardEnabled` | Show Group Leaderboard (existing) |
| `studentGroupTodayEnabled` | Show Today in Group |
| `studentGroupOverallEnabled` | Show Overall in Group |

**Cascade (server + admin UI):**

- Turning **off** Individual (or Group) main → force Today + Overall for that section off.
- If Today **and** Overall for a section are both off → force that section’s main off.
- Ranks off → student/mentor cannot open leaderboard (existing); child toggles irrelevant while Ranks is off.
- Expose full feature bag via `studentLeaderboardFeatures()` for student/mentor clients.

**UI**

- Admin: [`admin/src/pages/admin/settings.tsx`](admin/src/pages/admin/settings.tsx) — six toggles under Student portal leaderboard (Ranks remains parent).
- Student/mentor: [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx) — hide Individual/Group tabs and Today/Overall options per flags; if only one period remains, show it without a useless toggle; if a kind is hidden, don’t default to it.
- API: [`api/src/modules/leaderboards/routes.ts`](api/src/modules/leaderboards/routes.ts) — reject portal calls for disabled kind/period (403), same pattern as current group gate.

---

## 1. Roles, assignment, enforcement

### Schema ([`api/prisma/schema.prisma`](api/prisma/schema.prisma))

- Extend `AdminRole` with `super_admin`.
- Add optional `AdminUser.courseId` → `Course` (`onDelete: SetNull`), indexed. Mentors keep `groupId`; chairman/super_admin typically `courseId = null`.
- **New migration only** (immutable migrations rule).

### Auth / middleware

- Update [`api/src/lib/jwt.ts`](api/src/lib/jwt.ts), [`api/src/middleware/auth.ts`](api/src/middleware/auth.ts), [`api/src/lib/portal-actor.ts`](api/src/lib/portal-actor.ts):
  - `requireSuperAdmin` — mutations for colleges/courses/admin-user assignment / catalog.
  - `requireAdmin` — `admin` **or** `super_admin` (CRUD within scope).
  - `requireAdminOrChairman` / portal reads — include `super_admin`.
  - Chairman remains mutation-blocked.

### Program scope rewrite ([`api/src/lib/program-scope.ts`](api/src/lib/program-scope.ts) + [`admin/src/lib/program-scope.tsx`](admin/src/lib/program-scope.tsx))

| Actor | Behavior |
|-------|----------|
| `admin` + `courseId` | Scope **forced** to that course’s college+course. No switcher. API rejects other `collegeId`/`courseId`. |
| `admin` + `courseId=null` (legacy) | Current single picker (unchanged until deleted). |
| `super_admin` | **Write path:** required single college+course (header/picker or per-form dropdowns). **Read path (Dashboard/Leaderboard/Reports):** multi-select `collegeIds[]` + `courseIds[]`. |
| `chairman` | Multi-select only; all APIs they hit are read-only. |

Server must re-validate assignment on every request (never trust client). List/aggregate queries for multi-select filter with `courseId IN (...)` (and college consistency).

### Admin user CRUD

- Only **Super Admin** creates/edits/deletes Admins and assigns **required** `courseId` for new `admin` users ([`api/src/modules/admin/routes.ts`](api/src/modules/admin/routes.ts), [`admin/src/pages/admin/admins.tsx`](admin/src/pages/admin/admins.tsx)).
- Reassign = set different `courseId` (still one at a time).
- Super Admin manages Chairmen similarly (no course assignment).
- Mentors: still group-bound; Super Admin (or scoped admin within same course) creates mentors for groups in that course — keep existing mentor flows but scope-check `group.courseId`.

### Super Admin mutation UX

On create/edit screens (Attendance, Quiz, Reflection, Activity, etc.), Super Admin sees **required College → Course** cascading dropdowns (options from active catalog). Scoped admin forms omit them (implied by lock). Prefer one shared `ProgramTargetFields` component in admin app; API still requires scope params.

### Nav / guards ([`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx))

- Super Admin: full nav + Colleges/Courses catalog + Admins.
- Scoped Admin: same operational nav as today’s admin, no cross-program colleges switcher; no creating other admins (or hide Admins page).
- Chairman: Dashboard, Leaderboards, Reports (and Assessments if already allowed as view) — filters only.

---

## 2. College / Course catalog + registration

### Seed ([`api/prisma/seed.ts`](api/prisma/seed.ts) + related)

Replace/extend ASM-centric seed for DISHA with:

| College | Courses |
|---------|---------|
| IBMR | PGDM, MBA REGULAR, MBA PREMIUM, MCA |
| IIBR | PGDM |
| IPS | MBA REGULAR, MBA PREMIUM |

- Codes: stable slugs (e.g. `PGDM`, `MBA_REGULAR`, `MBA_PREMIUM`, `MCA`).
- Specializations: keep existing PGDM specialization list linked to **each** PGDM course (IBMR + IIBR); other courses have none until you add them.
- Seed default `CourseProgramSetting` rows (including new leaderboard keys) per course.
- Ghost/dev constants: update [`api/prisma/seeds/constants.ts`](api/prisma/seeds/constants.ts) off ASM if still referenced.

### Super Admin catalog UI

Enhance [`admin/src/pages/admin/colleges.tsx`](admin/src/pages/admin/colleges.tsx) (and course nested APIs in [`api/src/modules/colleges/routes.ts`](api/src/modules/colleges/routes.ts)): add / activate-disable / delete College and Course (soft-disable preferred when students exist; hard delete only if unused). Super Admin only for write; registration reads active pairs only.

### Student registration ([`student/src/pages/register.tsx`](student/src/pages/register.tsx) + auth register schema)

- College dropdown → Course dropdown filtered by selected college + `active`.
- Specialization dropdown filtered by selected course (empty list OK).
- No change to “pairs” as a separate entity — **Course rows under College are the pairs**.

---

## 3. Super Admin & Chairman multi-select filters

**Surfaces:** Dashboard, Leaderboards, Reports (admin app).

- Replace single-scope gate on those pages with a **College (multi) → Course (multi)** filter bar.
- Persist selection in localStorage (e.g. `disha.admin.programFilter`) separately from write-scope key.
- API: accept repeated/query-array `collegeIds` + `courseIds` on dashboard/leaderboard/reports aggregations; validate courses belong to selected colleges; empty selection → no data or prompt to select.
- Auto-expand: when user selects course name `PGDM`, add IBMR + IIBR to college selection if those courses exist; same pattern for any shared course name.
- Scoped Admin: no filter bar; data always their `courseId`.

Wire through existing dashboard/reports libs ([`api/src/lib/dashboard-reports.ts`](api/src/lib/dashboard-reports.ts), [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts), admin dashboard/leaderboard pages).

---

## 4. Disqualification (merge)

- Cherry-pick / merge branch `disqualification` (`5192299`) into `multi-college` per [`quiz_disqualify_responses_37e6b1f6.plan.md`](quiz_disqualify_responses_37e6b1f6.plan.md).
- Resolve conflicts with multi-course (`courseId` on quizzes, `requireProgramScope`).
- Authorization: `requireAdmin` path — scoped admin only for attempts in their course; Super Admin with selected course scope; chairman **cannot** toggle (plan already admin-only).
- Append [`deploy/CHANGES.md`](deploy/CHANGES.md) for migration + API/admin/student rebuilds.

---

## Implementation order

1. Schema: `super_admin` + `AdminUser.courseId` + disqualify fields (one or two new migrations).
2. Scope middleware + JWT/role helpers + legacy-null behavior.
3. Leaderboard settings + student/mentor gating.
4. Seed catalog + Super Admin college/course CRUD restrictions.
5. Admin assignment UI/API; lock scoped admin UX; Super Admin write dropdowns.
6. Multi-select filters on Dashboard / Leaderboard / Reports.
7. Merge/finish Disqualify UI + scoring filters.
8. `deploy/CHANGES.md` + env examples only if new vars appear (none expected).

---

## Out of scope

- Auto-migrating existing admins to Super Admin or course assignment (you will delete/recreate).
- MBA/MCA specialization lists.
- Student messaging for disqualification.
- Changing mentor portal beyond leaderboard feature flags + disqualify badge from the plan.
