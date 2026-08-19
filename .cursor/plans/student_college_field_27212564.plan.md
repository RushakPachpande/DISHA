---
name: Student college field
overview: Add an admin-managed College catalog, require it on student registration and profile completeness, and reuse the existing post-login onboarding gate so students without a college cannot enter the student portal.
todos:
  - id: schema-migration
    content: Add College model, Student.collegeId, new Prisma migration; wipe colleges in seed without inserting any
    status: completed
  - id: api-colleges-students
    content: Colleges CRUD routes; register/me/admin student/onboarding/publicStudent/profileComplete
    status: completed
  - id: student-ui-gate
    content: Register + profile-setup college select; profile display; login → onboarding path; types
    status: completed
  - id: admin-ui
    content: Colleges management page, nav/route, student list/edit/bulk college field
    status: completed
  - id: deploy-changelog
    content: Append deploy/CHANGES.md with migrate + rebuild steps
    status: completed
isProject: false
---

# Student college field and admin catalog

Admins manage a College list the same way they manage Specializations. Students must pick one college on register. Existing students with `collegeId` null are treated as profile-incomplete and are sent to `/onboarding/profile` after login until they save a college.

```mermaid
flowchart LR
  login[Login or register]
  gate{onboarding.nextStep}
  profile["/onboarding/profile"]
  rest[Chairman / group / dashboard]
  login --> gate
  gate -->|"no collegeId"| profile
  profile -->|"PUT /api/students/me"| rest
  gate -->|"college set"| rest
```

## Data model

In [`api/prisma/schema.prisma`](api/prisma/schema.prisma):

- New `College` model mirroring `Specialization`: `id`, unique `name`, `active`, timestamps, `students`. Map to `colleges`.
- On `Student`: optional `collegeId` / `college` relation and `@@index([collegeId])`. Keep nullable in the DB so already-registered rows remain valid.

New **append-only** migration (do not edit existing SQL). Do **not** insert any college rows in the migration.

[`api/prisma/seed.ts`](api/prisma/seed.ts): add `prisma.college.deleteMany()` in the wipe (after students) so resets stay clean. **Do not** create any colleges. After seed, the catalog is empty until an admin adds names.

## API

Clone [`api/src/modules/specializations/routes.ts`](api/src/modules/specializations/routes.ts) as `api/src/modules/colleges/routes.ts` and mount in [`api/src/app.ts`](api/src/app.ts):

- `GET /api/colleges` — public, `active: true` (register + profile-setup)
- `GET /api/colleges/all` — admin, includes inactive
- `POST /` / `PATCH /:id` / `DELETE /:id` (soft deactivate) — admin
- Zod: trimmed name, min 2, max ~120 (college names run longer than specializations)

Wire college through student payloads:

- [`api/src/lib/onboarding.ts`](api/src/lib/onboarding.ts): `profileComplete` also requires `collegeId`. Include `collegeId` and `college: { id, name }` on `publicStudent`.
- [`api/src/modules/auth/routes.ts`](api/src/modules/auth/routes.ts): `registerSchema` requires `collegeId` UUID; verify active college; persist on create. Include `college` on student `include`.
- [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts): `PUT /me` accepts `collegeId` (active college); student list/detail includes; admin `PATCH` and bulk-update can set/clear college like specialization.
- Group selection already rejects incomplete profiles via `PROFILE_INCOMPLETE` once `profileComplete` includes college.
- Reports `profileCompletion` count: also require `collegeId` not null (same idea as name + specialization).

Student JWT/session flow is unchanged. Login/register/`GET /auth/me` already return `onboarding.nextStep`.

## Student portal

- [`student/src/pages/register.tsx`](student/src/pages/register.tsx): required College `Select` from `GET /api/colleges`, same pattern as specialization. Empty list shows a clear message (admins must add colleges first).
- [`student/src/pages/profile-setup.tsx`](student/src/pages/profile-setup.tsx): required College select; include `collegeId` in `PUT /api/students/me`. Existing students who already have name/specialization only need to pick college and continue.
- [`student/src/pages/profile.tsx`](student/src/pages/profile.tsx): show college name (view-only, same as specialization).
- Types in [`student/src/lib/types.ts`](student/src/lib/types.ts) and [`student/src/lib/auth.tsx`](student/src/lib/auth.tsx).

**Gate (no new step):** keep `nextStep: 'profile'`. [`RequireOnboarding`](student/src/components/guards.tsx) already blocks home/quiz/attendance/profile until `nextStep === 'dashboard'`. After login, [`login.tsx`](student/src/pages/login.tsx) currently always `navigate('/')`; change it to use the same `onboardingPath(nextStep)` helper as register so missing college goes straight to profile setup.

No free-text “Other”: only colleges the admin created. Students cannot skip the select.

## Admin portal

- New page cloned from [`admin/src/pages/admin/specializations.tsx`](admin/src/pages/admin/specializations.tsx): add / edit name, activate/deactivate, bulk select.
- Route `/admin/colleges` in [`admin/src/App.tsx`](admin/src/App.tsx); Management nav item next to Specializations in [`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx).
- [`admin/src/pages/admin/students.tsx`](admin/src/pages/admin/students.tsx): show college; allow assign/clear on edit and bulk update, same as specialization.

## Deploy

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull → `api` `npm ci` → `npx prisma migrate deploy` → restart API → rebuild `student` and `admin` static apps. Note: existing students are gated until they pick a college; admins must add colleges **before** new registration can succeed.

## Verification

- Admin: create/rename/deactivate colleges; deactivated names disappear from student dropdowns but stay on `/all`.
- New register: cannot submit without college; after success, onboarding proceeds as today.
- Existing student without `collegeId`: login → profile setup → cannot reach `/` until college is saved.
- Student with college: login → existing chairman/group/dashboard path unchanged.
- Seed/reset still wipes data and does **not** insert colleges.
