---
name: HOD role and fixes
overview: Add a course-locked, read-only HOD role; fix cross-course CSV export leakage; hide sidebar program chrome for course-scoped roles; and let admins review submitted quiz answers with a Responses count.
todos:
  - id: hod-schema-api
    content: Add AdminRole.hod migration + JWT/portal/scope/middleware/createAdmin wiring
    status: completed
  - id: hod-admin-ui
    content: HOD nav allowlist, Admins create form, view-only Students/Mentors
    status: completed
  - id: export-scope
    content: Fix quiz/attendance/report export roster queries to course/program scope
    status: completed
  - id: scope-chrome
    content: Hide sidebar Program for course-scoped roles; remove Editing label when locked
    status: completed
  - id: quiz-responses
    content: Responses (N) tab + admin attempt detail API + answer review sheet
    status: completed
  - id: deploy-changelog
    content: Add newest-first deploy/CHANGES.md entry (migrate + API restart + admin rebuild)
    status: completed
isProject: false
---

# HOD role, scoped exports, scope chrome, quiz answer review

## Defaults (locked in)

- **HOD accounts:** Super Admin creates/edits them on the existing [Admins](admin/src/pages/admin/admins.tsx) page (`role = hod` + required `courseId`), same pattern as course admin — not a separate Chairmen-style page.
- **HOD nav:** Dashboard, Students (view-only), Mentors (view-only), Leaderboards, Reports, Profile. No Quizzes/Attendance/mutations. Mentors included because you explicitly required mentor visibility.
- **Exports:** Fix server-side roster queries (UI already sends scope params). Primary bug is quiz CSV; patch the same class of bugs elsewhere.

```mermaid
flowchart LR
  subgraph roles [Portal roles]
    SA[super_admin]
    CA[admin course-locked]
    HOD[hod course-locked read-only]
    CH[chairman multi-filter read-only]
  end
  SA --> MultiFilter[Program filter + mutations]
  CA --> LockedMutate[Locked course + mutations]
  HOD --> LockedRead[Locked course + reads only]
  CH --> MultiRead[Multi-filter + reads only]
```

---

## 1. New role: `hod`

### Schema / migration

- Add `hod` to `AdminRole` in [api/prisma/schema.prisma](api/prisma/schema.prisma).
- New migration only (immutable migrations): `ALTER TYPE "AdminRole" ADD VALUE 'hod';` via `npx prisma migrate dev --name admin_role_hod` from `api/`.

### API identity & scope

| File | Change |
|------|--------|
| [api/src/lib/jwt.ts](api/src/lib/jwt.ts) | Add `'hod'` to `JwtRole` + `isAdminPortalRole`; keep out of `isMutatingAdminRole` |
| [api/src/lib/portal-actor.ts](api/src/lib/portal-actor.ts) | Portal + `isCourseScopedAdmin` = `(admin \|\| hod) && courseId`; optional `isHod` |
| [api/src/lib/program-scope.ts](api/src/lib/program-scope.ts) | Course lock via updated `isCourseScopedAdmin`; do **not** add to `canUseMultiProgramFilter` |
| [api/src/middleware/auth.ts](api/src/middleware/auth.ts) | Add `hod` to `requireAdminOrChairman` (reads). Add `requireAdminOrHod` (or expand GET allowlists) for students/mentors list. **Do not** add to `requireAdmin` |
| [api/src/modules/admin/routes.ts](api/src/modules/admin/routes.ts) | `createAdminSchema`: `hod` requires `courseId` like `admin`; forbid `groupId`; Super Admin-only create; list/update/publicAdmin typing |
| Auth / sockets | Treat HOD like course admin for portal login + `courseId` room join; exclude from mutation/session-kick paths that target only mutating admins |

### Read APIs HOD needs (today blocked)

- **Students list/detail:** [api/src/modules/students/routes.ts](api/src/modules/students/routes.ts) list uses `requireStaff` (no HOD). Allow HOD on **GET** list/detail/ids only; keep POST/PATCH/DELETE on `requireAdmin`.
- **Mentors list:** `GET /api/admin/admins` uses `requireAdmin`. Allow HOD; existing course-scoped branch already returns mentors for `actor.courseId` once `isCourseScopedAdmin` includes HOD. Keep create/patch/delete on `requireAdmin`.
- **Dashboard / reports / leaderboards:** already `requireAdminOrChairman` + program filter — add `hod` there so locked scope applies.

### Admin UI

| File | Change |
|------|--------|
| [admin/src/lib/auth-types.ts](admin/src/lib/auth-types.ts) / [auth-utils.ts](admin/src/lib/auth-utils.ts) / [api.ts](admin/src/lib/api.ts) | Mirror API role helpers |
| [admin/src/pages/admin/layout.tsx](admin/src/pages/admin/layout.tsx) | `hodGroups` + `hodCanAccess` allowlist; redirect off other routes |
| [admin/src/pages/admin/admins.tsx](admin/src/pages/admin/admins.tsx) | Role option HOD + course picker (like admin) |
| [admin/src/pages/admin/students.tsx](admin/src/pages/admin/students.tsx) / [mentors.tsx](admin/src/pages/admin/mentors.tsx) | Gate create/import/edit/delete behind `isMutatingAdminRole` so HOD is view-only |
| Reports / leaderboards / dashboard | Prefer `isMutatingAdminRole` / existing chairman-safe paths; no new mutation affordances |

---

## 2. Program-scoped exports (fix CSV leakage)

**Root cause (MCA Day 1 quiz):** [api/src/lib/quiz-export.ts](api/src/lib/quiz-export.ts) loads all non-ghost students (`realStudentWhere`) with no `courseId` filter, then emits `not_attempted` rows for every other course.

### Must fix

1. **Quiz results export** — Pass scope / use `quiz.courseId` in student (+ grants) queries; update call site in [api/src/modules/quizzes/routes.ts](api/src/modules/quizzes/routes.ts).
2. **Attendance session export** — Same pattern in [api/src/lib/attendance.ts](api/src/lib/attendance.ts) `sessionAttendanceExport` + attendance route.
3. **Reports helpers that ignore `courseIds`** — In [api/src/modules/reports/routes.ts](api/src/modules/reports/routes.ts), thread filter into `attendanceRows`, `quizRows`, `reattemptRows`, `activityMarksRows`, `activityPerformanceRows`, `reflectionGradingRows` (even if unused by current UI).

Reflection/activity result exports already scope by resource id; question/template downloads are N/A. No admin client change required (`api.ts` already attaches scope).

---

## 3. Scope chrome: hide sidebar Program; drop “Editing” for locked roles

### Sidebar

In [admin/src/pages/admin/layout.tsx](admin/src/pages/admin/layout.tsx), wrap the `border-b-brand-green/30` `SidebarProgramControls` block so it renders only when **not** `isCourseScopedAdmin(user)` (covers course admin + HOD). Keep `ProgramFilterProvider` mounted so locked filter/API params still work.

### Header chip

In [admin/src/components/header-edit-scope.tsx](admin/src/components/header-edit-scope.tsx):

- Course-locked (`locked`): show Lock + `College · Course` only — **omit** the “Editing” label (applies to course admin and HOD).
- Super Admin picker: keep “Editing” as today.
- Chairman: still `null` (unchanged).

---

## 4. Quiz Responses: count + answer review (admin / super_admin)

### Tab count

In [admin/src/pages/admin/quiz-detail.tsx](admin/src/pages/admin/quiz-detail.tsx):

```tsx
<TabsTrigger value="responses">Responses ({quiz._count.attempts})</TabsTrigger>
```

(Use the quiz payload’s attempt count so the badge is visible before opening the tab.)

### View submitted answers

- **API:** `GET /api/quizzes/admin/:quizId/attempts/:attemptId` with `requireAuth` + `requireAdmin` + `requireProgramScope`, assert quiz in scope, load attempt for that quiz, reuse `presentAttempt(..., includeAnswers: true)` (extract shared helper from [api/src/modules/attempts/routes.ts](api/src/modules/attempts/routes.ts) if needed). Always include answers for admins (ignore `answersVisible`).
- **UI:** On Responses table, make submitted / auto_submitted rows open a Sheet/Dialog. Duplicate student review presentation into admin (`QuizOption` review mode + `optionReviewState` from student quiz-kit/utils — no cross-app import). Show correct / wrong / missed like the student review screen.

---

## Deploy

Newest-first entry in [deploy/CHANGES.md](deploy/CHANGES.md):

- Apps: `api` + `admin`
- Steps: pull → `npx prisma migrate deploy` → API restart → rebuild/redeploy admin SWA

---

## Out of scope

- HOD access to Quizzes, Attendance, Settings, Assessments, or any mutations
- Changing chairman multi-program filter behavior
- Shared packages between student/admin
