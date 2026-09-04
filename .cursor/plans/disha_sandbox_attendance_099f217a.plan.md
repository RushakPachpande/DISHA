---
name: DISHA sandbox attendance
overview: Keep legacy induction Docker (5433) completely untouched as the rollback/production-safe DB. Use and refresh only the existing DISHA stack (5435) as the multi-college sandbox with a full read-only clone from PGDM, then harden attendance so sessions stay strictly course-scoped.
todos:
  - id: refresh-disha
    content: Bring up DISHA stack; run db:disha:import-legacy (read-only from induction → wipe/load disha_induction + multi-course backfill); verify counts
    status: completed
  - id: disha-docs-comments
    content: Polish DISHA compose comments + DISHA_LOCAL_DEV.md safety note; never edit legacy compose
    status: completed
  - id: attendance-harden
    content: Harden validateAndMark, adminMarkAttendance, status/roster, hasTodayAttendanceMarked for courseId boundary
    status: completed
  - id: verify-tsc
    content: Typecheck api after attendance changes; confirm no legacy compose diffs
    status: completed
isProject: false
---

# DISHA sandbox refresh + attendance course boundary

## Safety rule (non-negotiable)

| Touch | Leave alone |
|-------|-------------|
| [`docker-compose-disha.yml`](docker-compose-disha.yml), [`docker-compose-disha-cloudbeaver.yml`](docker-compose-disha-cloudbeaver.yml), DISHA scripts/docs, `api/.env.disha` | [`docker-compose.yml`](docker-compose.yml), [`docker-compose-cloudbeaver.yml`](docker-compose-cloudbeaver.yml), `induction-postgres` volume/data |

- Local legacy / VPS live data stays on **5433 / `induction`**.
- Multi-college work runs only against **5435 / `disha_induction`** via `api/.env.disha` ([`api/src/config/load-env.ts`](api/src/config/load-env.ts)).
- Clone is **read-only from legacy** → **write only into DISHA** ([`scripts/clone-legacy-to-disha.mjs`](scripts/clone-legacy-to-disha.mjs)).

```mermaid
flowchart LR
  legacy["induction-postgres :5433 induction"]
  disha["disha-induction-postgres :5435 disha_induction"]
  api["API with .env.disha"]
  legacy -->|"pg_dump read-only"| disha
  api --> disha
```

## Part 1 — Refresh DISHA with full PGDM data

No need for a third database. DISHA already is the isolated sandbox; refresh it with a full dump.

1. **Ensure both containers are up** (legacy only as dump source; DISHA as target):
   - `npm run db:up` (legacy — do not `down -v`)
   - `npm run db:disha:stack:up` (or `db:disha:up`)
2. **Confirm API env** points at DISHA (`DATABASE_URL` → `:5435/disha_induction` per [`api/.env.disha.example`](api/.env.disha.example)). Do not point multi-college tooling at `:5433/induction`.
3. **Full import** (existing script):
   - `npm run db:disha:import-legacy`
   - Behavior: migrate DISHA schema → wipe DISHA data tables (keeps `_prisma_migrations`) → `pg_dump` from `induction-postgres` → restore into `disha-induction-postgres` → run [`api/prisma/backfill-multi-course.ts`](api/prisma/backfill-multi-course.ts) with college IDs preserved.
4. **Light DISHA compose/doc polish only** (legacy compose files unchanged):
   - Clarify comments in DISHA compose that this stack is the **multi-college sandbox**, never production.
   - Update [`deploy/DISHA_LOCAL_DEV.md`](deploy/DISHA_LOCAL_DEV.md) one-liner: “legacy = rollback; DISHA = experiment; import-legacy refreshes DISHA from PGDM.”
5. **Verify after import**: student/quiz/attendance counts on DISHA roughly match legacy; CloudBeaver on **8979** only for DISHA inspection.

If DISHA volume is badly corrupted, reset **only** DISHA: `npm run db:disha:reset` then re-run `db:disha:import-legacy` — never `docker compose down -v` on the legacy project.

## Part 2 — Attendance course security boundary

**Already enforced on student QR mark** in [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts) `validateAndMark`:

```ts
if (session.courseId !== student.courseId) {
  throw new AppError(400, 'Invalid or expired attendance QR.', 'INVALID_QR');
}
```

Sessions are created with `courseId: scope.courseId` under `requireProgramScope()` in [`api/src/modules/attendance/routes.ts`](api/src/modules/attendance/routes.ts). Cross-course QR scan already fails.

**Harden defense-in-depth** (same file + routes as needed):

1. **`validateAndMark`** — reject missing `session.courseId` / `student.courseId` with an explicit error before the inequality (no null-session loophole).
2. **`adminMarkAttendance`** — require `student.courseId === session.courseId` (and reject null session course) so admin cannot mark a student into another course’s session even if a bad `studentId` slips past the route.
3. **`attendanceAdminStatus` / `loadAbsentStudents`** — scope `registeredCount` and absent roster by `session.courseId` (today they use global `realStudentWhere` only → wrong counts across courses).
4. **`hasTodayAttendanceMarked`** — when used for quiz gating, only count present records for sessions matching the student’s `courseId` (defense-in-depth if mark stays correct).
5. No frontend trust: client may parse `courseId` from QR; **server remains source of truth** (already true).

## Out of scope

- Editing or recreating [`docker-compose.yml`](docker-compose.yml) / CloudBeaver legacy.
- Deleting DISHA compose (keep and use as sandbox).
- Prod VPS cutover to multi-college (local DISHA only until you finalize).
- Changing student attendance UI beyond what API errors already surface.

## Done when

- Legacy `induction` DB/volume never written by this work.
- DISHA holds a full clone of current PGDM data + multi-course backfill.
- Local multi-college branch runs only against DISHA.
- Cross-course QR remains rejected; admin mark + roster/status are course-scoped; typecheck clean; append [`deploy/CHANGES.md`](deploy/CHANGES.md) only if API attendance behavior changes need a VPS note later (local-only DISHA refresh does not).
