---
name: Mentor portal overhaul
overview: Move mentors to a view-only student-portal app under `/mentor`, strip the old mentor-admin workflows, and add college-email bulk import, table password resets with first-login change, and reflection question import with an evaluation toggle.
todos:
  - id: schema-migration
    content: "New Prisma migration: collegeEmail, mustChangePassword, evaluationEnabled; drop dashboard + ActivityEvaluation tables"
    status: completed
  - id: auth-dual-login
    content: Student login detects mentor; JWT typ student + role mentor; admin login rejects mentors; refresh/me/requireAuth; mustChangePassword gate
    status: completed
  - id: mentor-readonly-api
    content: Replace mentor evaluate/dashboard routes with read-only home/attendance/quizzes/reflections/activities for assigned group
    status: completed
  - id: student-portal-mentor-ui
    content: MentorShell + /mentor routes; copy/adapt pages; reuse student leaderboard; student profile shows mentor + college email
    status: completed
  - id: strip-admin-mentor
    content: Remove mentor shell, daily dashboard, evaluation unlock UI; split Mentors management page; activity scoring stays admin-only
    status: completed
  - id: college-email-import
    content: Students page field + sample/import with Overwrite/Pass/Cancel matched by login email
    status: completed
  - id: password-reset-buttons
    content: Table reset buttons for students/admins/mentors with require-change-at-next-login checkbox
    status: completed
  - id: reflection-import-toggle
    content: Sample/import questions; evaluationEnabled toggle; skip AI and auto-accept when OFF
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md for migration + API restart + student/admin rebuilds
    status: completed
isProject: false
---

# Mentor portal, college email, passwords, reflections

Mentors stay as `AdminUser` rows with `role: mentor` and one `groupId`. They become a **view-only** group observer in the **student app**. They cannot score activities, edit students, or use the admin portal. Admins keep activity scoring on the existing activity detail page.

```mermaid
flowchart LR
  login[Student login form]
  login --> lookup{Email in Student?}
  lookup -->|yes| studentHome["/ student shell"]
  lookup -->|no, mentor AdminUser| mentorHome["/mentor MentorShell"]
  adminLogin[Admin login] --> adminOnly["role admin only"]
```

## 1. Schema (new migration only)

Update [`api/prisma/schema.prisma`](api/prisma/schema.prisma), then `npx prisma migrate dev --name mentor_portal_college_email_passwords`.

**Add**
- `Student.collegeEmail String? @unique @map("college_email")`
- `Student.mustChangePassword Boolean @default(false)`
- `AdminUser.mustChangePassword Boolean @default(false)`
- `Reflection.evaluationEnabled Boolean @default(true)`
- `ReflectionQuestion.expectedAnswer` allow empty (`String @default("")`) so unevaluated reflections can omit it

**Drop** (previous mentor module)
- `MentorDashboardField`, `MentorDashboardSubmission`, `MentorDashboardResponse`, `MentorDashboardFieldType`
- `ActivityEvaluation`, `ActivityEvaluationIndividual`, `ActivityEvaluationGroup` (mentors no longer evaluate; admin already writes `IndividualActivityScore` / `GroupActivityScore` directly)

Do not edit [`api/prisma/migrations/20260818120000_mentor_module`](api/prisma/migrations/20260818120000_mentor_module/migration.sql).

## 2. Auth: student vs mentor on student login

Mentors share the **student cookie family** so they use the student origin.

- JWT: `typ: 'student'`, `role: 'mentor'` (keep `typ` as portal/cookie; `role` as identity)
- [`POST /api/auth/login`](api/src/modules/auth/routes.ts): look up `Student` first; if missing, look up active `AdminUser` with `role: mentor`; issue the matching token + `induction_rt_student` cookie
- Login response for mentors: `{ token, user: publicPortalUser(...), mustChangePassword }` (no onboarding)
- [`POST /api/auth/admin/login`](api/src/modules/auth/routes.ts): reject `role === 'mentor'` with a message to use the student portal
- [`requireAuth`](api/src/middleware/auth.ts): if `typ === 'student'` and `role === 'mentor'`, load `AdminUser` (not `Student`) and check `session.adminUserId`
- Refresh (`audience: 'student'`): if session has `adminUserId` and that user is an active mentor, reissue a mentor token
- [`GET /api/auth/me`](api/src/modules/auth/routes.ts): return portal user when `role === 'mentor'`
- [`loadPortalActor`](api/src/lib/portal-actor.ts): already loads by `sub`; works once auth is correct

**Forced password change**
- Include `mustChangePassword` on student + portal public user payloads
- `POST /api/auth/password` (authed): set new password, clear flag, bump `sessionVersion`, revoke other sessions
- If `mustChangePassword` is true, current password is not required (they just signed in with the temp password)
- After login, student app redirects to `/change-password` or `/mentor/change-password` until the flag is cleared

Student app ([`student/src/lib/auth.tsx`](student/src/lib/auth.tsx), [`student/src/lib/api.ts`](student/src/lib/api.ts), [`student/src/components/guards.tsx`](student/src/components/guards.tsx)):
- Accept `role: 'student' | 'mentor'` in session storage (keep `typ === 'student'` for refresh)
- `GuestOnly`: mentors → `/mentor` (or change-password)
- `RequireStudent` / `RequireMentor` so the two shells cannot mix
- Skip onboarding for mentors

## 3. Student sees assigned mentor

Extend [`publicStudent`](api/src/lib/onboarding.ts) with:
- `collegeEmail`
- `mentor: { name, email } | null` from `group.mentor` (`AdminUser` where `role = mentor`)

Show both on [`student/src/pages/profile.tsx`](student/src/pages/profile.tsx) (read-only). College email is never a login field.

## 4. Mentor student-portal UI (`/mentor`)

Copy [`student/src/components/student-shell.tsx`](student/src/components/student-shell.tsx) → `MentorShell` (same mobile chrome). Copy existing admin mentor pages and strip mutations rather than designing from scratch.

**Nav (5 tabs, mobile-safe)**
- Home `/mentor` — copy [`mentor-home.tsx`](admin/src/pages/admin/mentor-home.tsx); drop daily-dashboard KPIs; show group name, member count, today’s present/absent
- Group `/mentor/students` — copy read-only bits of [`students.tsx`](admin/src/pages/admin/students.tsx) + date picker for attendance (present/absent per session that day). **No edit/import/deactivate**
- Progress `/mentor/progress` — inner tabs: Quizzes (name, window, who attempted, score), Reflections (who submitted), Activities (group/member marks). View only
- Ranks `/mentor/leaderboard` — **reuse** [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx) as-is (same UI students see). Treat mentors like students for visibility: change [`assertStudentPortalBoard`](api/src/modules/leaderboards/routes.ts) so only `role === 'admin'` bypasses global toggles
- Profile `/mentor/profile` — copy [`admin/src/pages/admin/profile.tsx`](admin/src/pages/admin/profile.tsx): name, login email, group, change password

**Read-only mentor APIs** (replace current evaluate/dashboard handlers in [`api/src/modules/mentor/routes.ts`](api/src/modules/mentor/routes.ts)):

| Endpoint | Purpose |
|---|---|
| `GET /api/mentor/home` | Group + member count + today attendance summary |
| `GET /api/mentor/students` | Group roster (or keep scoped `GET /api/students`) |
| `GET /api/mentor/attendance?date=` | Sessions that IST day + per-student present/absent |
| `GET /api/mentor/quizzes` | Published/closed quizzes + window + per-member attempt/score |
| `GET /api/mentor/reflections` | Reflections + per-member completion (no expected answers / scores) |
| `GET /api/mentor/activities` | Activities for the group + existing marks |

All `requireAuth` + `requireRoles('mentor')` + `requireMentorGroup`. No POST/PUT/PATCH except password.

## 5. Strip mentor from admin portal

- [`admin/src/App.tsx`](admin/src/App.tsx), [`layout.tsx`](admin/src/pages/admin/layout.tsx), [`role-pages.tsx`](admin/src/pages/admin/role-pages.tsx): admin-only; remove mentor nav, daily-dashboard routes, role switches
- Delete: `mentor-home.tsx`, `mentor-activities.tsx`, `mentor-activity-eval.tsx`, `mentor-daily.tsx`, `mentor-leaderboard.tsx`, `daily-dashboard-fields.tsx`, `daily-dashboard-submissions.tsx`
- [`activity-detail.tsx`](admin/src/pages/admin/activity-detail.tsx): remove evaluations table + Unlock (admin still enters scores via existing score UI)
- [`students.tsx`](admin/src/pages/admin/students.tsx): remove `role === 'mentor'` read-only branch
- [`admin-login.tsx`](admin/src/pages/admin-login.tsx): drop “or mentor” copy
- [`require-admin.tsx`](admin/src/components/require-admin.tsx): mentors never authenticate here

## 6. Separate Mentors admin page

- Split [`admins.tsx`](admin/src/pages/admin/admins.tsx): Admins tab only (create admin, activate/deactivate)
- New [`admin/src/pages/admin/mentors.tsx`](admin/src/pages/admin/mentors.tsx) copied from the current Mentors tab (create, assign/reassign group, activate/deactivate)
- Nav: `/admin/mentors` next to Admins
- Reuse `GET/POST/PATCH /api/admin/admins` with `role: mentor` (no API split required)

## 7. College email on Students page + bulk import

Not System Settings. On [`admin/src/pages/admin/students.tsx`](admin/src/pages/admin/students.tsx):
- Column + edit-dialog field `collegeEmail`
- Download sample + import, same Overwrite / Pass / Cancel dialog as [`chairman.tsx`](admin/src/pages/admin/chairman.tsx)

**Sample columns:** `email` (login), `collegeEmail`

| Mode | Behavior |
|---|---|
| Overwrite | Set college email for matched students even if already filled |
| Pass | Fill only when `collegeEmail` is currently empty |
| Cancel | Close, no request |

Match on normalized login `email`. Skip unknown emails; return `{ updated, skipped, errors }` like chairman import.

API: `GET /api/students/college-email/sample.xlsx`, `POST /api/students/college-email/import` (`requireAdmin`, `mode: overwrite | unassigned`). Also allow `collegeEmail` on `PATCH /api/students/:id`.

## 8. Password reset buttons + first-login toggle

Shared reset dialog: new password, confirm, checkbox **Require password change at next login** (default on).

- Students table: KeyRound button (do not open the full edit dialog). Keep the edit-dialog reset as-is or point it at the same endpoint
- Admins table + Mentors table: same button
- API: `POST /api/students/:id/password` and `POST /api/admin/admins/:id/password` (`requireAdmin`): hash, set `mustChangePassword`, bump `sessionVersion`, revoke sessions. Block resetting yourself on the admins endpoint (use profile instead)

Copy create-admin/mentor forms to include the same checkbox for new accounts.

## 9. Reflection question import + evaluation toggle

Copy quiz import from [`api/src/modules/quizzes/routes.ts`](api/src/modules/quizzes/routes.ts) and [`quiz-detail.tsx`](admin/src/pages/admin/quiz-detail.tsx).

- `GET /api/reflections/:id/questions/sample.xlsx` — columns `text`, `expectedAnswer`
- `POST /api/reflections/:id/import` — append questions (draft-friendly)
- Toggle `evaluationEnabled` on create/edit ([`reflection-detail.tsx`](admin/src/pages/admin/reflection-detail.tsx))

| Toggle | Publish rules | On student submit |
|---|---|---|
| ON | Every question needs a non-empty expected answer | Existing OpenRouter grading vs threshold ([`reflection-grading.ts`](api/src/lib/reflection-grading.ts)) |
| OFF | Expected answers optional | Skip AI; set `reviewStatus: auto_passed`, `matchScore: null` — accept immediately |

Hide pending-review UI when evaluation is off. Keep bulk approve/reject for evaluated reflections.

## 10. Deploy log

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull → `api/` `npm ci` → `npx prisma migrate deploy` → restart API → rebuild student + admin.
