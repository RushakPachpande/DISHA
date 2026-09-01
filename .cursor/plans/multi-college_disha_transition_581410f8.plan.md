---
name: Multi-College DISHA Transition
overview: Evolve the existing codebase (same repo, feature branch) into DISHA — multi-college/multi-course with Course as tenancy boundary, per-course settings, server-enforced scope, and ASM+PGDM backfill into a new database. All production/VPS changes are documented only; you execute them manually after explicit confirmation.
todos:
  - id: schema-course-model
    content: "Phase 1: Add Course model, courseId FKs, CourseProgramSetting, indexes; create Prisma migrations on feature branch"
    status: completed
  - id: backfill-script
    content: "Phase 2: Build api/prisma/backfill-multi-course.ts with ASM+PGDM backfill and verification report (script only; no prod execution)"
    status: completed
  - id: program-scope-api
    content: "Phase 3: Implement api/src/lib/program-scope.ts + requireProgramScope middleware + student/mentor resolvers"
    status: completed
  - id: scope-modules-settings
    content: "Phase 4: Refactor settings.ts to per-course; scope all content modules including attempts, public, dev/prune"
    status: completed
  - id: scope-calculations
    content: "Phase 5: Thread courseId through all calculation/report libs and per-course leaderboard cache"
    status: completed
  - id: admin-scope-ui
    content: "Phase 6: Admin program-scope context, courses CRUD UI, scope-aware API client, all admin pages"
    status: completed
  - id: student-ui
    content: "Phase 7: Student registration college→course→specialization; group-select; types; QR parser"
    status: completed
  - id: archive-chairman
    content: "Phase 8: Archive chairman module (onboarding, guards, admin nav, API flag); keep code"
    status: completed
  - id: disha-rename
    content: "Phase 9: PGDM→DISHA rename in api/admin/student app code only (exclude deploy/env/workflows)"
    status: completed
  - id: tests-reorganize
    content: "Phase 10: Move API tests to api/src/tests/; update package.json; add scoped calculator tests"
    status: completed
  - id: dev-seeds
    content: "Phase 11: Update dev seeds for multi-course local testing"
    status: completed
  - id: docs-and-verify
    content: "Phase 12: Write deploy/DISHA_MULTI_COLLEGE_CUTOVER.md + append deploy/CHANGES.md; run local build/test only"
    status: completed
isProject: false
---

# Multi-College / Multi-Course DISHA Transition Plan (v2)

## Requirements traceability

| Requirement ([`to-do/Multi-College.txt`](to-do/Multi-College.txt)) | Plan coverage |
|---|---|
| College → multiple courses (MBA, MCA, PGDM) | `Course` model under `College`; courses CRUD in admin |
| Everything mapped to college + course | `courseId` FK on students, groups, content, specializations, settings |
| Admin/Chairman: filter by college then course | Program scope UI + `?collegeId=&courseId=` on all admin API calls |
| Students/Mentors: same behavior as today | Scope from auth (`student.courseId`, mentor `group.courseId`); no scope picker in student app |
| DB supports reports/dashboard calculations | Scope all lib calculators; per-course caches; indexes on `courseId` |
| Secure cross-course isolation | `program-scope.ts`; 404 on cross-scope ID access; student scope never from client |
| Reliable parallel usage | Per-course leaderboard cache; DB indexes; no global aggregation locks |
| Rename PGDM → DISHA in application code | Phase 8; **exclude** `deploy/`, `.env*`, `.github/`, nginx/domain configs |
| Tests in `src/tests` | `api/src/tests/` (only app with tests today) |
| Production safety | **No production changes by agent** — docs only; you execute manually |

---

## Hard boundary: what the agent builds vs what you do manually

```mermaid
flowchart LR
  subgraph agent [Agent builds in codebase]
    Schema[Migrations plus schema]
    API[Scoped API and libs]
    UI[Admin and student UI]
    Scripts[Backfill script]
    Docs[Cutover runbook plus CHANGES entry]
    LocalVerify[Local build and test]
  end

  subgraph user [You execute manually on VPS]
    NewDB[Create disha-induction DB]
    Migrate[prisma migrate deploy]
    Backfill[Run backfill script]
    EnvSwitch[Switch DATABASE_URL]
    Restart[Restart API and rebuild frontends]
    Smoke[Production smoke test]
    Rollback[Rollback if needed]
  end

  agent --> Docs
  Docs --> user
```

### Agent WILL do (in repo, on feature branch)

- Prisma schema + migrations
- API scope layer + all module/calculation changes
- Admin/student UI changes
- Backfill script (`api/prisma/backfill-multi-course.ts`)
- Dev seed updates (`api/prisma/seed.ts`, related seeds)
- Test moves to `api/src/tests/`
- PGDM → DISHA rename in `api/`, `admin/`, `student/` application code
- **Documentation only:** new [`deploy/DISHA_MULTI_COLLEGE_CUTOVER.md`](deploy/DISHA_MULTI_COLLEGE_CUTOVER.md) + append entry to [`deploy/CHANGES.md`](deploy/CHANGES.md)

### Agent will NOT do (requires your manual action + explicit confirmation)

- Touch production VPS, production Postgres, or live `DATABASE_URL`
- Edit `.env`, `.env.prod`, `.env.dev`, or any real environment file
- Edit GitHub workflows, nginx configs, domain maps, or `docker-compose.yml` on VPS
- Run `prisma migrate deploy` against production
- Run backfill against production
- Restart production services (`pm2`, `systemctl`, nginx reload)
- Push to production branch or trigger deploy pipelines

**Production gate:** Any step that could affect live PGDM users requires **your explicit triple confirmation** before the agent even suggests executing it. Default mode during build: **local/dev only**.

### Repository strategy (confirmed — no new project)

- **Same repo**, long-lived feature branch: `feature/disha-multi-college`
- PGDM production stays on current branch + current DB until **you** cut over
- DISHA tested locally against a **separate local database** (`disha_induction`) you create manually
- Rollback = keep old DB + redeploy previous release tag (documented in cutover runbook)

---

## Confirmed design decisions

| Decision | Choice |
|---|---|
| Admin/Chairman | All see all colleges; **must select college → course**; server enforces on every request |
| Chairman reports/leaderboards | Same college → course filter as admin (read-only UI unchanged) |
| Settings | **Per course** (dates, geofence, policies, leaderboard flags, login freeze) |
| Student email/phone | **Globally unique** (schema unchanged) |
| Specializations | **Per course** |
| Chairman video | **Archive** — disable in UX/onboarding; keep code + DB fields |
| Production data | New DB `disha-induction`; backfill to **ASM + PGDM**; old DB preserved |
| PGDM → DISHA rename | Application code only; skip deploy/env/workflows |

---

## Current state (gap)

- [`api/prisma/schema.prisma`](api/prisma/schema.prisma): `College` exists; **no `Course`**; `Student.collegeId` is metadata only
- Groups, quizzes, activities, reflections, assessments, attendance, specializations, [`api/src/lib/settings.ts`](api/src/lib/settings.ts) — **all global**
- Calculations in [`leaderboard.ts`](api/src/lib/leaderboard.ts), [`daily-score-engine.ts`](api/src/lib/daily-score-engine.ts), [`dashboard-reports.ts`](api/src/lib/dashboard-reports.ts) pool **all students**
- Admin/chairman: no tenancy; mentors: group-only
- Partial DISHA branding exists; `PGDM` remains in QR prefix, localStorage keys, UI copy

```mermaid
flowchart TB
  subgraph target [Target tenancy]
    College --> Course
    Course --> Group
    Course --> Content[Quizzes Activities Attendance Settings Specs]
    Student --> College
    Student --> Course
    Student --> Group
    AdminChairman[Admin Chairman] -->|"collegeId plus courseId"| API
    API --> Content
  end
```

---

## Phase 1 — Database schema

### 1.1 New `Course` model

```prisma
model Course {
  id        String   @id @default(uuid())
  collegeId String   @map("college_id")
  name      String   // "PGDM", "MBA"
  code      String   // stable short key
  active    Boolean  @default(true)
  // timestamps + relations

  @@unique([collegeId, code])
  @@unique([collegeId, name])
  @@index([collegeId])
  @@map("courses")
}
```

### 1.2 Add `courseId` FK to

| Model | Notes |
|---|---|
| `Student` | Required after backfill; validate `collegeId === course.collegeId` |
| `Group` | `@@unique([courseId, code])`, `@@unique([courseId, name])` |
| `Quiz`, `Activity`, `Reflection`, `Assessment`, `AttendanceSession` | Program content |
| `Specialization` | `@@unique([courseId, name])` |

Child tables (attempts, scores, records) stay scoped via parent join — no redundant `courseId` unless query perf requires it later.

### 1.3 Per-course settings

New `CourseProgramSetting` (`courseId` + `key` composite PK). Refactor [`settings.ts`](api/src/lib/settings.ts) to `getSettings(courseId)` / `updateSettings(courseId, patch)`. Keep `SystemSetting` readable during migration; deprecate after backfill.

### 1.4 Indexes

`@@index([courseId])` on all scoped tables; composites on `(courseId, active)`, `(courseId, date)` where hot.

### 1.5 Migrations

Append-only migrations per project rules. Strategy: add nullable `courseId` → backfill script sets values → second migration sets `NOT NULL` (or combined on fresh `disha_induction` DB).

---

## Phase 2 — Backfill script (runs locally / by you on VPS)

New: [`api/prisma/backfill-multi-course.ts`](api/prisma/backfill-multi-course.ts)

1. Target DB must already have schema migrated (you point `DATABASE_URL` manually)
2. Ensure college **ASM** exists
3. Create course **PGDM** under ASM
4. Set `courseId` on all groups, students, content, specializations
5. Copy `system_settings` → `course_program_settings` for PGDM
6. Print verification report (row counts, orphans, college/course consistency)

**Agent provides the script; you choose when/where to run it.**

---

## Phase 3 — Program scope API layer

New: [`api/src/lib/program-scope.ts`](api/src/lib/program-scope.ts)

- `ProgramScope = { collegeId, courseId }`
- `resolveAdminProgramScope(req)` — from query params
- `resolveStudentProgramScope(studentId)` — from DB, ignore client `courseId`
- `resolveMentorProgramScope(groupId)` — via `group.courseId`
- Where builders: `studentWhere`, `groupWhere`, `contentWhere`
- `assertResourceInScope()` — 404 on mismatch

Middleware `requireProgramScope` on all admin/chairman routes except auth, college/course management.

**QR attendance:** [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts) — replace `PGDM1` with `DISHA1` + course binding; update [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx).

---

## Phase 4 — API modules (all scoped)

| Module | Scope changes |
|---|---|
| [`colleges/routes.ts`](api/src/modules/colleges/routes.ts) | Nested courses CRUD; public `GET /api/colleges` includes active courses per college |
| [`specializations/routes.ts`](api/src/modules/specializations/routes.ts) | Per `courseId` |
| [`groups/routes.ts`](api/src/modules/groups/routes.ts) | Per `courseId` |
| [`quizzes`](api/src/modules/quizzes/routes.ts), [`activities`](api/src/modules/activities/routes.ts), [`reflections`](api/src/modules/reflections/routes.ts), [`assessments`](api/src/modules/assessments/routes.ts), [`attendance`](api/src/modules/attendance/routes.ts) | Per `courseId` |
| [`attempts/routes.ts`](api/src/modules/attempts/routes.ts) | Scope via quiz/student course |
| [`auth/routes.ts`](api/src/modules/auth/routes.ts) | Register with `collegeId` + `courseId`; update [`api/src/lib/onboarding.ts`](api/src/lib/onboarding.ts) — remove chairman step |
| [`admin/routes.ts`](api/src/modules/admin/routes.ts) | Settings per `courseId` |
| [`students/routes.ts`](api/src/modules/students/routes.ts) | Admin lists scoped; self routes use auth course |
| [`mentor/routes.ts`](api/src/modules/mentor/routes.ts) | Implicit via group |
| [`leaderboards/routes.ts`](api/src/modules/leaderboards/routes.ts) | Per course |
| [`reports/routes.ts`](api/src/modules/reports/routes.ts) | `collegeId` + `courseId` on all endpoints |
| [`public/routes.ts`](api/src/modules/public/routes.ts) | Colleges + courses for registration |
| [`dev/routes.ts`](api/src/modules/dev/routes.ts) + prune scripts | Respect course scope where applicable |

### Calculation libraries (must scope or reports break)

[`leaderboard.ts`](api/src/lib/leaderboard.ts), [`daily-score-engine.ts`](api/src/lib/daily-score-engine.ts), [`dashboard-reports.ts`](api/src/lib/dashboard-reports.ts), [`reports-overview.ts`](api/src/lib/reports-overview.ts), [`attendance-report.ts`](api/src/lib/attendance-report.ts), [`student-report.ts`](api/src/lib/student-report.ts), [`group-daily-performance.ts`](api/src/lib/group-daily-performance.ts), [`daywise-performance-trend.ts`](api/src/lib/daywise-performance-trend.ts), [`resolve-quiz.ts`](api/src/lib/resolve-quiz.ts), [`score-history.ts`](api/src/lib/score-history.ts)

- Replace global `overallIndividualCache` with **per-`courseId` cache**
- Extend `registeredScope` / `activeScope` to accept `ProgramScope`

---

## Phase 5 — Chairman module archive

Keep files: [`chairman.ts`](api/src/lib/chairman.ts), [`chairman/routes.ts`](api/src/modules/chairman/routes.ts), [`student/src/pages/chairman.tsx`](student/src/pages/chairman.tsx).

| Area | Action |
|---|---|
| [`api/src/lib/onboarding.ts`](api/src/lib/onboarding.ts) | Remove `chairman` from `nextStep` flow |
| [`student/src/components/guards.tsx`](student/src/components/guards.tsx) | Remove chairman onboarding redirect |
| [`admin/src/pages/admin/layout.tsx`](admin/src/pages/admin/layout.tsx) | Hide `/admin/chairman` nav item |
| Admin settings | Hide chairman toggles |
| API | `CHAIRMAN_MODULE_ENABLED = false`; skip `CHAIRMAN_REQUIRED` gate |
| DB | No drops |

---

## Phase 6 — Admin frontend

- New [`admin/src/lib/program-scope.tsx`](admin/src/lib/program-scope.tsx) — college → course selector, `localStorage` key `disha.admin.programScope`
- Block admin pages until scope selected ([`layout.tsx`](admin/src/pages/admin/layout.tsx))
- Extend [`admin/src/lib/api.ts`](admin/src/lib/api.ts) — append scope query params automatically
- Courses UI on [`colleges.tsx`](admin/src/pages/admin/colleges.tsx) or new [`courses.tsx`](admin/src/pages/admin/courses.tsx)
- [`settings.tsx`](admin/src/pages/admin/settings.tsx) — per selected course
- All list pages inherit scope (students, groups, quizzes, attendance, reports, leaderboards, etc.)
- Chairman UI: same scope selector; read-only pages filtered

---

## Phase 7 — Student frontend

| File | Change |
|---|---|
| [`register.tsx`](student/src/pages/register.tsx) | College → Course → Specialization; remove PGDM copy |
| [`profile-setup.tsx`](student/src/pages/profile-setup.tsx) | Course-aware specialization |
| [`group-select.tsx`](student/src/pages/group-select.tsx) | Groups in student's course only |
| [`program-hero.tsx`](student/src/components/program-hero.tsx) | DISHA / dynamic course name |
| [`attendance.tsx`](student/src/pages/attendance.tsx) | New QR parser |
| [`types.ts`](student/src/lib/types.ts) | `courseId`, `course` on student |

Students and mentors: **no scope picker** — backend enforces.

---

## Phase 8 — PGDM → DISHA rename (application code only)

| Location | Change |
|---|---|
| Root [`package.json`](package.json) | `asm-pgdm-induction` → `disha-induction` |
| [`admin/src/lib/attendance-qr-session.ts`](admin/src/lib/attendance-qr-session.ts) | `disha.attendanceQr`, `disha-attendance-qr` |
| [`admin/src/lib/leaderboard-display-window.ts`](admin/src/lib/leaderboard-display-window.ts) | `disha-leaderboard-display` |
| [`admin/src/pages/admin/students.tsx`](admin/src/pages/admin/students.tsx) | `disha.admin.columns.students` |
| [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts) | `DISHA1` + course binding |
| [`api/src/lib/reflection-grading.ts`](api/src/lib/reflection-grading.ts) | `DISHA` |
| Seeds / restore logs | `DISHA` |
| [`api/src/index.ts`](api/src/index.ts) | `DISHA API` |

**Do not touch:** `deploy/` (except new runbook + CHANGES append), `.github/`, `.env*`, nginx, domains, `docker-compose.yml`.

---

## Phase 9 — Tests → `api/src/tests/`

```
api/src/tests/
  attendance-report.test.ts
  cors-origin.test.ts
  daily-group-score.test.ts
  leaderboard.test.ts
  assessment-engines/enneagram.test.ts
```

Update [`api/package.json`](api/package.json) `test` script. Add scoped-input test cases where calculators change.

---

## Phase 10 — Dev seeds (local testing)

Update [`api/prisma/seed.ts`](api/prisma/seed.ts) and related seeds to create:
- Sample college(s) with multiple courses (e.g. ASM → PGDM + MBA)
- Scoped groups, specializations, settings per course
- Enables local multi-course security testing before you touch production

---

## Phase 11 — Documentation (agent writes; you execute)

### New: [`deploy/DISHA_MULTI_COLLEGE_CUTOVER.md`](deploy/DISHA_MULTI_COLLEGE_CUTOVER.md)

Manual runbook sections:
1. Pre-cutover checklist (backup prod DB, tag current release)
2. Create `disha-induction` database on VPS Postgres
3. Point **staging/temporary** `DATABASE_URL` to new DB (you edit env manually)
4. `npm ci` in `api/` → `npx prisma migrate deploy`
5. Run `tsx prisma/backfill-multi-course.ts` with prod backup source
6. Verify row counts / smoke test on staging URLs
7. Production cutover: switch `DATABASE_URL`, restart API, rebuild admin + student
8. Post-cutover: regenerate attendance QR sessions (prefix change)
9. Rollback procedure: revert `DATABASE_URL` to old DB + redeploy previous tag
10. Decommission old DB only after 7–14 days stable

### Append to [`deploy/CHANGES.md`](deploy/CHANGES.md)

Short entry referencing the runbook — **steps only, no secrets, no hostname edits**.

---

## Phase 12 — Local verification (agent runs before PR)

### Security
- Cross-course ID tampering returns 404
- Admin without `courseId` returns 400
- Invalid college/course pair returns 400
- Mentor limited to own group in correct course

### Data / reports
- ASM+PGDM backfill counts match source (on local copy of backup)
- Second course (MBA seed) produces isolated leaderboards
- Settings change on PGDM does not affect MBA

### Build
- `api`: `npm run build && npm test`
- `admin` + `student`: `npm run build`
- No new TS/lint errors in touched files

---

## Implementation order

```mermaid
flowchart LR
  P1[Schema] --> P2[Backfill script]
  P2 --> P3[program-scope]
  P3 --> P4[Settings per course]
  P4 --> P5[Content modules]
  P5 --> P6[Calculations]
  P6 --> P7[Admin UI]
  P7 --> P8[Student UI]
  P8 --> P9[Chairman archive]
  P9 --> P10[DISHA rename]
  P10 --> P11[Tests move]
  P11 --> P12[Dev seeds]
  P12 --> P13[Docs plus local verify]
```

**Estimated touch:** ~60–80 API files, ~25 admin files, ~10 student files, 2–3 migrations, 1 backfill script, 2 doc files.

---

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Cross-course data leak | Central `program-scope.ts`; auth-derived student scope; 404 on mismatch |
| Breaking live PGDM | Agent never touches prod; feature branch; old DB preserved |
| Report regression | Update unit tests; local parity check vs backup on `disha_induction` |
| Parallel load | Per-course cache; `courseId` indexes |
| QR invalid after deploy | Document session regeneration in cutover runbook; you run during maintenance window |

---

## Ready to build after your confirmation

Once you confirm this plan, implementation proceeds on branch `feature/disha-multi-college` with **local/dev targets only**. Production cutover remains entirely in your hands via [`deploy/DISHA_MULTI_COLLEGE_CUTOVER.md`](deploy/DISHA_MULTI_COLLEGE_CUTOVER.md).
