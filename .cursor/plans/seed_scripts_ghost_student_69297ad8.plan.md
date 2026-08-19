---
name: Seed scripts ghost student
overview: Add modular additive Prisma seed scripts (including a non-destructive `seed-production.ts`) for production specializations, Group 1–11, settings, and Practice Quiz, plus a ghost student who can use the full student app but is excluded from reports, attendance tracking, leaderboards, occupancy, and mentor rosters.
todos:
  - id: seed-modules
    content: Add prisma/seeds/* helpers + seed-production.ts + npm scripts; call ghost from wipe seed.ts without changing wipe behavior
    status: completed
  - id: ghost-schema
    content: Add Student.isGhost + new Prisma migration; seed ghost upsert; env example GHOST_STUDENT_PASSWORD
    status: completed
  - id: exclude-ghost
    content: Filter isGhost from reports, attendance admin/export, leaderboards, occupancy, capacity, mentor/activities/chairman/stats
    status: completed
  - id: admin-badge
    content: Expose isGhost on publicStudent; Test badge on admin students list/detail; hide from mentor lists
    status: completed
  - id: docs-deploy
    content: README seed notes + deploy/CHANGES.md (migrate, env, seed:production, restart, admin rebuild)
    status: completed
isProject: false
---

# Additive seed scripts and ghost student

## Seed layout

Keep the existing wipe seed [`api/prisma/seed.ts`](api/prisma/seed.ts) as-is for local reset (still interactive, still deletes). Extract shared catalog helpers so they can be run **individually** and composed by production seed.

New files under [`api/prisma/seeds/`](api/prisma/seeds/):

| File | Behavior (never deletes) |
|------|--------------------------|
| `constants.ts` | Production specialization names, Group 1–11, sample quiz questions (moved from seed.ts), ghost identity |
| `specializations.ts` | Upsert 11 production specializations by **name** |
| `groups.ts` | Upsert Group 1–11 by **name** |
| `settings.ts` | Call existing `seedDefaultSettings()` so missing keys are created; already-configured values stay |
| `practice-quiz.ts` | Create **Practice Quiz** + sample MCQs only if no quiz with that name exists |
| `ghost-student.ts` | Upsert the ghost student |

Orchestrator: [`api/prisma/seed-production.ts`](api/prisma/seed-production.ts) — runs settings → specializations → groups → practice quiz → ghost. **No `deleteMany`.** **No admin create.** Safe to re-run on a live DB.

Each file is a CLI (`import.meta.url` main) plus an exported `seedX()` function.

npm scripts in [`api/package.json`](api/package.json):

```
prisma:seed:production
prisma:seed:specializations
prisma:seed:groups
prisma:seed:settings
prisma:seed:quiz
prisma:seed:ghost
```

Default Prisma seed in [`api/prisma.config.ts`](api/prisma.config.ts) stays `prisma/seed.ts`. After the wipe catalog in `seed.ts`, also call `seedGhostStudent()` so local reset gets the tester too.

## Production catalog values

**Specializations** (upsert by unique `name`, leave existing rows such as “Marketing” in place):

- Marketing + Artificial Intelligence
- HR + Artificial Intelligence
- Business Analytics + AI
- OSCM + Artificial Intelligence
- International Finance + AI
- Agri Business + AI
- AI Marketing
- Pharmaceutical Management
- Real Estate Marketing
- Financial Management
- Human Resource Management

**Groups** (upsert by unique `name`; capacity = `defaultGroupCapacity` from settings):

- Names: `Group 1` … `Group 11`
- Preferred codes: `G01` … `G11`
- If a preferred code is already taken (e.g. local Phoenix `G01`), create with fallback `GRP01` … `GRP11` so the add still succeeds

**Also from current seed.ts (additive only):** default settings keys if missing; one draft Practice Quiz with the existing sample single/multi MCQs if that quiz name is absent.

No colleges catalog dump (same as today). Ghost helper creates college **ASM** only when zero colleges exist; otherwise it attaches the ghost to the first active college.

## Ghost student

New nullable-safe flag on [`Student`](api/prisma/schema.prisma):

```prisma
isGhost Boolean @default(false) @map("is_ghost")
@@index([isGhost])
```

New append-only migration (do not edit existing SQL).

**Identity (agreed):**

- Email: `ghost@asm.internal`
- Phone: `9999999999` (valid `6–9` start)
- Name: Internal Tester
- Local password default: `Ghost@1234`
- Production: require `GHOST_STUDENT_PASSWORD` in API env; fail the ghost seed with a clear error if missing when `NODE_ENV=production`
- Document the key (placeholder only) in [`api/.env.example`](api/.env.example)

Upsert by email: set `isGhost: true`, complete onboarding (`collegeId`, first production specialization, `chairmanVideoViewed` / `chairmanVideoPlaybackEnded`, assign **Group 1** if present and lock selection). On create, hash password; on re-run, update password only when `GHOST_STUDENT_PASSWORD` is set.

They use the real student APIs (login, quiz, scan attendance, view leaderboard, reflections). Attendance/quiz rows **are stored** so the student UI behaves normally.

## Exclusion rule (server-owned)

Shared helper [`api/src/lib/real-student.ts`](api/src/lib/real-student.ts): `isGhost: false` for every aggregate that is a report, KPI, occupancy, or tracking list.

```mermaid
flowchart LR
  ghost[Ghost student]
  app[Student portal APIs]
  db[DB rows stored]
  reports[Reports KPIs exports]
  attendAdmin[Attendance admin live lists]
  boards[Leaderboards]
  mentor[Mentor rosters eval]
  ghost --> app --> db
  db -.-> reports
  db -.-> attendAdmin
  db -.-> boards
  db -.-> mentor
```

Filter `student: { isGhost: false }` (and filtered `_count`) in:

- [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts) — all student/attendance/quiz/reattempt/group/activity/reflection exports, dashboard/overview registered counts, occupancy, quiz participation, today present counts
- [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts) — `registeredCount`, absent roster, session export, `presentCount` (do not use unfiltered `_count.records`)
- [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts) — admin records list
- [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts) — daily/overall individual; group totals and `memberCount` omit ghost scores and membership
- [`api/src/lib/quiz-export.ts`](api/src/lib/quiz-export.ts)
- [`api/src/modules/groups/routes.ts`](api/src/modules/groups/routes.ts) — `memberCount` / `full`
- Group-select capacity in [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts) (`count` where `groupId` must exclude ghosts so they never take a seat)
- [`api/src/modules/admin/routes.ts`](api/src/modules/admin/routes.ts) `/stats`
- [`api/src/modules/activities/routes.ts`](api/src/modules/activities/routes.ts) — eligible/score rosters and member counts
- [`api/src/modules/mentor/routes.ts`](api/src/modules/mentor/routes.ts) — members and counts
- [`api/src/lib/chairman.ts`](api/src/lib/chairman.ts) named-student tracking list

**Admin Students list:** keep ghosts visible. Add `isGhost` to `publicStudent()`. Mentors: `scopedStudentListWhere` and `assertMentorCanViewStudent` exclude ghosts.

Admin UI: Badge “Test” on [`admin/src/pages/admin/students.tsx`](admin/src/pages/admin/students.tsx) and student detail. Extend the local `Student` type.

## Docs and deploy

- README Seed section: wipe vs additive scripts; ghost login; production env var
- Append [`deploy/CHANGES.md`](deploy/CHANGES.md): migrate, set `GHOST_STUDENT_PASSWORD` on VPS, `npm run prisma:seed:production` from `api/` (does not wipe), restart API, rebuild admin

## Out of scope

- Changing wipe-seed demo groups (Phoenix) or the five short specialization names
- Creating a production admin account
- Seeding a full college catalog
