---
name: Users Admins Nav Restructure
overview: Rename Mentors → Users (HOD + Mentors), merge Chairman into Admins, and fix Super Admin program-filter scoping so mentors/HODs and mentor group assignment stay within the selected course.
todos:
  - id: api-mentor-scope
    content: Enrich mentor publicAdmin with group course; enforce same-course group reassignment on create/PATCH
    status: completed
  - id: users-page
    content: "Replace Mentors with Users page: HOD + Mentors sections; Super Admin program filter"
    status: completed
  - id: admins-chairman
    content: Merge Chairman into Admins; remove HOD; section order Chairman → Admins → Super Admin
    status: completed
  - id: nav-routes
    content: Update layout nav, App routes, redirects; delete chairmen.tsx
    status: completed
  - id: deploy-validate
    content: Update deploy/CHANGES.md; run npm run check
    status: completed
isProject: false
---

# Users page + Admins restructure + mentor program scope

## Problem

- Super Admin [mentors.tsx](admin/src/pages/admin/mentors.tsx) lists all mentors: `GET /api/admin/admins` is unscoped for `super_admin`, and the page never uses `useProgramFilter`. Groups dropdown *is* program-scoped via `/api/groups/all`, so list vs assign UI disagree.
- Mentors are course-bound only through `AdminUser.groupId` → `Group.courseId`. API already blocks course admins from cross-course groups; Super Admin can still reassign a mentor to another course’s group on PATCH.
- Nav/pages: Mentors and Chairman are separate; HOD lives on Admins. Desired IA:

| Page | Sections (order) | Who |
|------|------------------|-----|
| **Users** (was Mentors) | HOD, Mentors | Super Admin: both; course admin/HOD: Mentors only (HOD view-only as today) |
| **Admins** | Chairman, Admins (course), Super Admin | Super Admin only |
| Delete | Chairman nav + `/admin/chairmen` page | — |

Assumption (from your Admins order omitting HOD): **move HOD management off Admins onto Users** — no duplicate HOD section on Admins.

## Architecture (after)

```mermaid
flowchart LR
  subgraph nav [System nav]
    Users["/admin/users"]
    Admins["/admin/admins"]
  end
  Users --> HODSec[HOD]
  Users --> MentorSec[Mentors]
  Admins --> ChairSec[Chairman]
  Admins --> CourseSec[Course admins]
  Admins --> SuperSec[Super admins]
  Filter[ProgramFilterBar] -->|Super Admin| Users
  Users -->|list filter| MentorsByCourse
  MentorsByCourse -->|group.courseId| API["GET/PATCH /api/admin/admins"]
```

## 1. API: mentor course visibility + same-course group lock

File: [api/src/modules/admin/routes.ts](api/src/modules/admin/routes.ts)

- Extend `adminSelect.group` to include `courseId` (and course name/college if useful for the table).
- Extend `publicAdmin` so mentors expose effective program ids, e.g. `courseId` / `collegeId` from `group.course` when `AdminUser.courseId` is null (keep HOD/admin behavior unchanged).
- On mentor **create/PATCH** `groupId` for **all** actors (including Super Admin):
  - Existing: group exists, not taken, course admin must match `actor.courseId`.
  - **New:** if the mentor already has a group, the new group’s `courseId` must equal the current group’s `courseId` (403/400). Prevents IBMR-MCA mentor → IBMR-MBA group.
- Keep `GET /api/admin/admins` returning the full set for Super Admin (Admins page still needs global chairman/admin/super_admin). Scoping for Users is client-side via program filter + enriched `courseId` (same pattern as not attaching program query params to `/api/admin/admins` in [admin/src/lib/api.ts](admin/src/lib/api.ts)).

No Prisma migration — schema already has `groupId` / `Group.courseId`.

## 2. Rename Mentors → Users page

- Rename/refactor [admin/src/pages/admin/mentors.tsx](admin/src/pages/admin/mentors.tsx) → `users.tsx` (`UsersPage`).
- Sections top → bottom: **HOD**, then **Mentors** (reuse table/dialog patterns from current mentors + HOD CRUD from [admins.tsx](admin/src/pages/admin/admins.tsx)).
- Super Admin: `useProgramFilter()`; filter HOD rows by `courseId`, mentor rows by effective `courseId`/`group.courseId` matching selected `filter.courseId` (and college when relevant). Include filter ids in React Query keys for groups (and list derived filters).
- Course admin: Mentors section only (server already course-scoped); no HOD CRUD.
- HOD role: Mentors read-only (`isMutatingAdminRole`); nav points to Users.
- Create/edit mentor: group options remain from scoped `/api/groups/all`; edit options only free groups **in the same course** as the mentor (aligns with API lock).
- HOD create/edit: college/course fields like today’s Admins HOD flow; for Super Admin prefer aligning create target with current program filter when set (same idea as other program-scoped creates).

## 3. Admins page: add Chairman, remove HOD

File: [admin/src/pages/admin/admins.tsx](admin/src/pages/admin/admins.tsx)

- Sections order: **Chairman** → **Course admins** (label “Admins” or keep “Course admins”) → **Super admins**.
- Merge create/edit/reset/delete/activate for `role === 'chairman'` from [chairmen.tsx](admin/src/pages/admin/chairmen.tsx) (no college/course).
- Remove HOD section, `hod` from create-role select, and HOD-specific course UI from this page.
- Create button / role select: `chairman` | `admin` | `super_admin`.

## 4. Navigation & routes

Files: [admin/src/pages/admin/layout.tsx](admin/src/pages/admin/layout.tsx), [admin/src/App.tsx](admin/src/App.tsx)

- Nav: replace Mentors → **Users** (`/admin/users`); remove Chairman item.
- `hodGroups` / `hodCanAccess`: `/admin/mentors` → `/admin/users`.
- Guards: `/admin/admins` stays `superAdminOnly`; `/admin/users` same access as today’s mentors (admin + super_admin + hod).
- Routes: register `users`; **redirect** `/admin/mentors` → `/admin/users`; remove `chairmen` route; redirect `/admin/chairmen` → `/admin/admins`.
- Delete [admin/src/pages/admin/chairmen.tsx](admin/src/pages/admin/chairmen.tsx) after merge.
- Leave `/admin/chairman` (video content page) untouched — different feature.

## 5. Deploy / validation

- Frontend-only + API behavior change → add newest-first entry in [deploy/CHANGES.md](deploy/CHANGES.md): pull, rebuild admin, restart API.
- After implementation (large/cross-cutting): run `npm run check` (or verify) per project rules.

## Out of scope

- No shared packages; no schema/migration.
- Chairman video module and `/admin/chairman` content page unchanged.
- Course admin still cannot create HOD/chairman/super_admin (existing API rules).
