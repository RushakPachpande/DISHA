---
name: Aug 22 three features
overview: Change reflections to a one-submit wizard with local drafts, add an admin emergency “Sign out all” flow with optional login freeze that never locks out admins, and introduce a Chairman role on the admin portal limited to Dashboard, Leaderboards, and Reports.
todos:
  - id: reflections-batch-submit
    content: Student reflection wizard (Back/Next, progress, localStorage drafts, final confirm) + batch POST /submit; retire per-question student submit
    status: completed
  - id: sign-out-all-freeze
    content: Admin Sign out all (keep acting admin), optional/nonAdminLoginsFrozen setting + login/refresh gates for non-admins
    status: completed
  - id: chairman-role
    content: Prisma chairman role, admin-portal login, page/API gating for Dashboard/Leaderboards/Reports, CRUD in admin portal
    status: completed
isProject: false
---

# 22-08-2026 implementation plan

Three independent features. Existing **Chairman** nav (`/admin/chairman`) stays as the **video mapping** page for admins; the new **Chairman role** is a separate login identity.

```mermaid
flowchart LR
  subgraph reflections [Reflections]
    Q1[Question 1] --> Qn[Question N]
    Qn --> Confirm[Confirm dialog]
    Confirm --> BatchPOST["POST /submit all answers"]
  end
  subgraph emergency [Sign out all]
    Dialog[Confirm plus freeze checkbox] --> Kick[Revoke non-acting-admin sessions]
    Kick --> FreezeOpt[Optional login freeze setting]
  end
  subgraph chairman [Chairman role]
    AdminLogin[Admin portal login] --> Pages[Dashboard Leaderboards Reports]
  end
```

---

## 1. Reflections: one-by-one UI, single final submit

**Problem:** [student/src/pages/reflection-take.tsx](student/src/pages/reflection-take.tsx) already shows one question at a time, but each **Submit answer** calls `POST /api/reflections/:id/questions/:questionId/answer`. Partial answers are stored immediately, so students who leave cannot finish after `endsAt`.

**Student UI** ([student/src/pages/reflection-take.tsx](student/src/pages/reflection-take.tsx)):

- Keep one question at a time. Reuse [student/src/components/quiz-kit.tsx](student/src/components/quiz-kit.tsx) `QuizProgress` (progress bar + “Question X of Y”).
- **Back** / **Next**. Next is disabled on a required question until it has non-empty text. Optional questions may be left blank.
- **Submit** only on the last question, and only when every **required** question is answered.
- Submit opens a confirmation dialog with explicit copy: this send is **final**, answers **cannot be edited later**, and it must succeed **before the reflection window closes**.
- Persist drafts in `localStorage` (key scoped by student id + reflection id) on every change so refresh does not lose work. Clear the key after a successful final submit.
- After completion or when the window is not live: keep today’s read-only review of saved answers.

**API** ([api/src/modules/reflections/routes.ts](api/src/modules/reflections/routes.ts)):

- Implement (or replace the current 410) `POST /api/reflections/:id/submit` with a body of all answers `{ answers: { questionId, text }[] }`.
- In one transaction: window must be `live` and status `published`; reject if already `completedAt`; create `ReflectionSubmission` if needed; write all `ReflectionAnswer` rows; run existing AI grading (`gradeReflectionAnswer`); set `completedAt`.
- Stop students from completing via per-question POST (return 410 or equivalent). Students who already have **partial** answers from the old flow: pre-fill those answers as **locked** in the UI, draft only unanswered questions locally, and let final submit create the remaining rows (do not overwrite existing answers).
- Server remains the authority: closed/ended window still rejects the batch submit.

**Deploy:** API restart after `api/src` change; student rebuild. No Prisma migration.

---

## 2. Sign out all + optional login freeze

**UI**

- **Sign out all** on the admin dashboard header (or next to Logout in [admin/src/pages/admin/layout.tsx](admin/src/pages/admin/layout.tsx)), **admin role only**.
- Confirm dialog: explain that students, mentors, chairman, and **other admin sessions** will be signed out immediately; the **acting admin stays signed in**.
- Checkbox: **Also freeze further logins** (students, mentors, chairman cannot sign in until freeze is lifted). Admins can always sign in.
- [admin/src/pages/admin/settings.tsx](admin/src/pages/admin/settings.tsx): toggle **Non-admin logins frozen**. Used to **turn freeze off** (and can turn it on without a mass kick). Visible/usable only to `admin`.

**API / data**

- Add `nonAdminLoginsFrozen: boolean` (default `false`) to [api/src/lib/settings.ts](api/src/lib/settings.ts) `AppSettings` via existing `SystemSetting` JSON rows — **no migration**.
- New admin-only endpoint, e.g. `POST /api/admin/emergency/sign-out-all` with `{ freezeLogins: boolean }`:
  - Revoke all `AuthSession` rows except the acting admin’s **current** `sid`.
  - Bump `sessionVersion` on all students and on all `AdminUser`s except the acting admin (so leftover JWTs die).
  - If `freezeLogins`, set `nonAdminLoginsFrozen`.
- Login/register/refresh for **student**, **mentor**, and **chairman**: if freeze is on, `403` with a clear message. **`admin` login and refresh always allowed.**
- PATCH settings already `requireAdmin`; include the new flag. Chairman must not be able to change freeze.

This matches “prevent DB changes” for non-admins: they are kicked, leftover tokens fail `sid`/`sessionVersion` checks, and they cannot log back in while frozen. Admins keep full write access.

**Deploy:** API restart + admin rebuild. Env templates unchanged.

---

## 3. Chairman role (admin portal, three pages)

**Schema** ([api/prisma/schema.prisma](api/prisma/schema.prisma)): add `chairman` to `AdminRole`. **New migration** (do not edit old migrations). No `groupId` (same as admin). Last-active-admin safeguards stay **`role === admin` only**.

**Auth**

- [api/src/lib/jwt.ts](api/src/lib/jwt.ts): `JwtRole` includes `'chairman'`.
- [api/src/middleware/auth.ts](api/src/middleware/auth.ts): `typ === 'admin'` accepts DB role `admin` **or** `chairman`. Add `requireAdminOrChairman` (`admin` | `chairman`). Keep `requireAdmin` as **admin-only** (students, quizzes, freeze, CRUD, etc.).
- [api/src/modules/auth/routes.ts](api/src/modules/auth/routes.ts): `POST /api/auth/admin/login` already blocks mentors; **allow chairman**. Freeze blocks chairman login.
- [api/src/lib/portal-actor.ts](api/src/lib/portal-actor.ts): `isChairman` helper; do not treat chairman as `isAdminRole` for mutating admin APIs.

**Read APIs chairman needs (same views as admin on those pages):**

- Reports: `/dashboard`, `/overview`, `/student`, `/attendance`, `/export` in [api/src/modules/reports/routes.ts](api/src/modules/reports/routes.ts) — switch `requireAdmin` → `requireAdminOrChairman`.
- Leaderboards: treat chairman like admin for **visibility bypass** (`req.auth?.role === 'admin'` in [api/src/modules/leaderboards/routes.ts](api/src/modules/leaderboards/routes.ts)).
- Group list used by dashboard/report filters: allow chairman on the GET used by those pages.
- Account: `/api/admin/account/password` and `/me` so they can use Profile / forced password change.

**Admin UI**

- Types/guards: [admin/src/lib/auth.tsx](admin/src/lib/auth.tsx), [admin/src/components/require-admin.tsx](admin/src/components/require-admin.tsx), [admin/src/pages/admin/layout.tsx](admin/src/pages/admin/layout.tsx) — allow `role === 'chairman'` into the portal.
- Chairman sidebar: **Dashboard**, **Leaderboards**, **Reports**, plus **Profile** (password) and Logout. Hide everything else (including Sign out all, Settings, video **Chairman** page, Live attendance QR).
- Deep links to forbidden routes → redirect to `/admin`.
- **Create/manage chairman users** in the admin portal: new System page patterned on [admin/src/pages/admin/mentors.tsx](admin/src/pages/admin/mentors.tsx) / extend [api/src/modules/admin/routes.ts](api/src/modules/admin/routes.ts) create schema with `role: 'chairman'` (no group). Only `admin` can CRUD chairmen.

**Deploy:** `npx prisma migrate deploy`, API restart, admin rebuild.

---

## Files likely touched

- Reflections: [student/src/pages/reflection-take.tsx](student/src/pages/reflection-take.tsx), [api/src/modules/reflections/routes.ts](api/src/modules/reflections/routes.ts)
- Emergency: [api/src/lib/settings.ts](api/src/lib/settings.ts), auth routes/middleware/sessions, [admin/src/pages/admin/dashboard.tsx](admin/src/pages/admin/dashboard.tsx) or layout, [admin/src/pages/admin/settings.tsx](admin/src/pages/admin/settings.tsx)
- Chairman: Prisma schema + migration, jwt/auth/admin/reports/leaderboards, admin App/layout/guards/new chairmen page
- [deploy/CHANGES.md](deploy/CHANGES.md) after implementation

---

## Out of scope

- Renaming the existing video **Chairman** page unless you want that label changed in a follow-up.
- Freezing **admin** writes or blocking admin login.
