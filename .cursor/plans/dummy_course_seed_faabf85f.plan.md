---
name: Dummy course seed
overview: Add a DISHA-only `seed-dummy-data.ts` that clones ASM/PGDM program structure onto each non-PGDM catalog course (IBMR/IPS), creates 50 students per course with randomized quiz/activity/reflection/attendance/assessment data so reports and charts work, plus an npm script. Capture future production-migration requirements (preserve colleges; clone content per course) without implementing the backfill in this pass.
todos:
  - id: seed-file
    content: "Create api/prisma/seed-dummy-data.ts: DISHA guards, clone PGDM content onto each non-PGDM catalog course, 50 students + randomized attempts/scores/attendance"
    status: completed
  - id: npm-script
    content: Add prisma:seed:dummy script to api/package.json
    status: completed
  - id: migration-todo
    content: Rewrite to-do/database-migration.txt as future cutover checklist (preserve colleges, clone content per course, no ASM remap)
    status: completed
isProject: false
---

# Dummy data seed for DISHA catalog courses

## Scope (this pass)

**Implement:** [`api/prisma/seed-dummy-data.ts`](api/prisma/seed-dummy-data.ts) + `prisma:seed:dummy` in [`api/package.json`](api/package.json).

**Not implementing now:** production legacy→disha import rewrite. That stays documented below for when DISHA is approved for prod (your “upcoming time” requirements). Current import still uses `BACKFILL_FORCE_ASM_PGDM=1` via [`scripts/import-prod-to-disha.mjs`](scripts/import-prod-to-disha.mjs).

## Why IBMR was empty last time (for later)

[`api/prisma/backfill-multi-course.ts`](api/prisma/backfill-multi-course.ts) `BACKFILL_PRESERVE_COLLEGE_IDS=1` assigns **students** to each college’s PGDM course, but `assignScopedEntities(primaryCourseId)` stamps **all** shared quizzes/sessions/activities/reflections/assessments onto the **single primary** college (most students — historically IIBR). Admin filters by `courseId`, so IBMR shows students with no program content.

Future prod path must **clone** (not reassign) shared legacy content onto **each** target course (IBMR/PGDM and IIBR/PGDM), and **must not** remap students to ASM.

## Prerequisites (dummy seed)

1. DISHA DB on `:5435` / `disha_induction` (same guard pattern as [`seed-disha.ts`](api/prisma/seed-disha.ts)).
2. Catalog already seeded: `npm run prisma:seed:catalog` → IBMR (`MCA`, `MBA_REGULAR`, `MBA_PREMIUM`) + IPS (`MBA_REGULAR`, `MBA_PREMIUM`) with groups + settings.
3. Source template: one existing **PGDM** course with real content (typically ASM/PGDM after import). Seed fails clearly if no PGDM course or if it has no quizzes/activities/reflections/attendance sessions to clone.

## Seed behavior

```mermaid
flowchart TD
  guard["Guard: DISHA + not production"]
  findPgdm["Find source PGDM course + content"]
  catalog["For each non-PGDM catalog course"]
  clone["Clone quizzes/questions/options, activities, reflections, attendance sessions, assessments"]
  students["Create 50 dummy students per course"]
  scores["Random quiz attempts, activity scores, reflection submissions, attendance records"]
  guard --> findPgdm --> catalog --> clone --> students --> scores
```

### Target courses

All courses from the DISHA catalog that are **not** `code === 'PGDM'`:

| College | Codes |
|---------|--------|
| IBMR | MCA, MBA_REGULAR, MBA_PREMIUM |
| IPS | MBA_REGULAR, MBA_PREMIUM |

(5 courses × 50 students = 250 students.)

### Per target course

1. **Idempotent skip** if dummy students already exist (detect via `collegeEmail` / email pattern `dummy.{collegeSlug}.{courseCode}.{nn}@disha.test`). Re-running must not duplicate.
2. **Clone content from PGDM** (new UUIDs, `courseId` = target):
   - Quizzes + questions + options (keep structure; status published/closed as source)
   - Activities (+ map `ActivityGroup` to this course’s groups by matching `code` G01–G10)
   - Reflections + questions
   - Attendance sessions (new tokens/prefixes as required by schema)
   - Assessments + questions (if source has any)
3. **Students (50):** fake names, `passwordHash` for `Test@1234`, `collegeId`/`courseId` set, round-robin into existing groups, `isGhost: false`, `isActive: true`.
4. **Participation with random scores** (enough for dashboard, leaderboards, heatmap, matrix, line charts):
   - `QuizAttempt` (authoritative, submitted) with random `score`/`maxScore` (and minimal responses if needed for integrity)
   - `IndividualActivityScore` / `GroupActivityScore` with random marks within max
   - `ReflectionSubmission` (+ answers) with random scores where the model stores them
   - `AttendanceRecord` for sessions (mix of present/absent)
   - Optional light `AssessmentAttempt` if assessments were cloned
5. **Daily performance:** do **not** precompute unless cheap; report routes already call `ensureDailyScoresForDates` on first load ([`api/src/lib/daily-score-engine.ts`](api/src/lib/daily-score-engine.ts)).

Leave **ASM/PGDM** students and content untouched.

### Guards and CLI

- Refuse if `DATABASE_URL` is not DISHA (`:5435` or `disha_induction`).
- Refuse if `NODE_ENV === 'production'`.
- Use [`runSeedCli`](api/prisma/seeds/run-cli.ts) pattern (or equivalent) for disconnect/exit codes.
- Script: `"prisma:seed:dummy": "tsx prisma/seed-dummy-data.ts"` in [`api/package.json`](api/package.json).

### Docs / todo note

Update [`to-do/database-migration.txt`](to-do/database-migration.txt) into a short checklist for the **future** prod cutover: read-only legacy dump → convert → preserve IBMR/IIBR colleges → **clone** program entities per college PGDM course → no ASM remap → verify reports per course filter. No code changes to import/backfill in this pass.

## Verification (after implement)

From `api/`:

```powershell
npm run prisma:seed:catalog
npm run prisma:seed:dummy
```

Then in admin: pick IBMR→MCA (etc.), confirm students, quizzes, attendance, activities, reflections appear and reports/heatmap/leaderboards populate. Re-run seed and confirm no duplicate students.

## Future phase (not this PR)

When production cutover is approved:

1. New import mode: preserve `collegeId` (IBMR/IIBR), create PGDM per college.
2. Replace “stamp null entities onto primary course” with **per-course clone** of sessions/quizzes/activities/reflections/assessments/groups (and remapped FKs for attempts/records onto the matching course + student set).
3. Keep legacy Docker Postgres read-only; DISHA remains a separate container/DB.
4. Do **not** use `BACKFILL_FORCE_ASM_PGDM` for that final cutover.
5. Update [`deploy/DISHA_MULTI_COLLEGE_CUTOVER.md`](deploy/DISHA_MULTI_COLLEGE_CUTOVER.md) / import docs accordingly.
