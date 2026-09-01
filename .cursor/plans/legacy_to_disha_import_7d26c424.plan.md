---
name: Legacy to DISHA import
overview: Copy all data read-only from the legacy induction Postgres (port 5433) into the DISHA dev database (port 5435), then run multi-course backfill so admin/student UIs show real legacy data under ASM → PGDM.
todos:
  - id: clone-script
    content: Create scripts/clone-legacy-to-disha.mjs with preflight, wipe, pg_dump pipe, verification
    status: completed
  - id: backfill-preserve
    content: Add BACKFILL_PRESERVE_COLLEGE_IDS mode to api/prisma/backfill-multi-course.ts
    status: completed
  - id: npm-scripts
    content: Add db:disha:import-legacy (root) and backfill:multi-course:disha (api)
    status: completed
  - id: docs
    content: Document import flow in deploy/DISHA_LOCAL_DEV.md
    status: completed
isProject: false
---

# Import legacy dev data into DISHA database

## Goal

Populate `disha_induction` (port **5435**) with the full contents of the legacy `induction` database (port **5433**) so you can test DISHA locally with real data — without modifying the legacy DB.

## Approach

Use **Postgres logical data copy** via Docker (`pg_dump` → `psql`), not a custom row-by-row Prisma copier. This is fast, preserves UUIDs/relationships, and handles all ~30 tables (including assessments, daily performance, etc.) that [`api/prisma/restore-from-backup.ts`](api/prisma/restore-from-backup.ts) does not cover.

```mermaid
flowchart LR
  legacy["Legacy DB\n5433 / induction"]
  disha["DISHA DB\n5435 / disha_induction"]
  backfill["backfill-multi-course\npreserve collegeIds"]
  legacy -->|"pg_dump --data-only\nread-only"| disha
  disha --> backfill
  backfill --> ui["dev:disha + admin/student"]
```

**Why not `pg_dump` full restore?** DISHA schema has extra tables/columns (`courses`, `course_id` FKs). A **data-only** dump from legacy omits those columns; they stay `NULL` until backfill.

## Implementation

### 1. Orchestrator script: [`scripts/clone-legacy-to-disha.mjs`](scripts/clone-legacy-to-disha.mjs)

Node script (no new npm deps) that:

1. **Preflight checks**
   - Legacy container `induction-postgres` is running and healthy
   - DISHA container `disha-induction-postgres` is running and healthy
   - DISHA schema is migrated (`npm run db:disha:migrate` if needed)

2. **Safety guards** (hard fail if violated)
   - Source must be `127.0.0.1:5433` / DB `induction` (container `induction-postgres`)
   - Target must be `127.0.0.1:5435` / DB `disha_induction` (container `disha-induction-postgres`)
   - Refuse URLs containing production hostnames or non-local ports

3. **Wipe DISHA data only** (keep `_prisma_migrations`)
   - `TRUNCATE ... RESTART IDENTITY CASCADE` on all public tables except `_prisma_migrations`
   - Run via `docker exec disha-induction-postgres psql ...`

4. **Copy data** (read-only on legacy)
   ```text
   docker exec induction-postgres pg_dump \
     -U induction -d induction \
     --data-only --no-owner --no-acl \
     --exclude-table=_prisma_migrations \
   | docker exec -i disha-induction-postgres psql -U disha -d disha_induction -v ON_ERROR_STOP=1
   ```

5. **Run multi-course backfill** on DISHA (see step 2 below)

6. **Print verification** — row counts for key tables (`students`, `groups`, `quizzes`, `attendance_records`, etc.) and confirm `course_id` is populated

Flags: `--dry-run` (print steps only), `--skip-wipe` (append mode; rarely needed).

### 2. Adjust backfill for legacy import: [`api/prisma/backfill-multi-course.ts`](api/prisma/backfill-multi-course.ts)

Current backfill **overwrites** `students.college_id` with ASM’s id:

```61:61:api/prisma/backfill-multi-course.ts
    prisma.student.updateMany({ where: { courseId: null }, data: { courseId, collegeId } }),
```

For imported legacy data, students already have correct `college_id` values. Change behavior when `BACKFILL_PRESERVE_COLLEGE_IDS=1` (set by clone script):

- **Per-college PGDM courses**: for each `colleges` row, `findOrCreate` a `PGDM` course under that college
- **Students**: set only `courseId` from their existing `collegeId` → that college’s PGDM course (do not touch `collegeId`)
- **Groups, specializations, quizzes, activities, reflections, assessments, attendance_sessions**: assign to the **primary** PGDM course (college with most students, or first college) — legacy had no course dimension, so one program course is correct for dev
- **Settings**: copy `system_settings` → `course_program_settings` for each PGDM course created (or primary only — primary is enough for dev UI)
- **Verification**: relax the `mismatchedStudents` check when preserve mode is on (students may belong to colleges other than ASM)

Default behavior (no env var) stays unchanged for production cutover runbook.

### 3. npm scripts

**Root [`package.json`](package.json):**
```json
"db:disha:import-legacy": "node scripts/clone-legacy-to-disha.mjs"
```

**API [`api/package.json`](api/package.json):**
```json
"backfill:multi-course:disha": "node scripts/with-disha-profile.mjs tsx prisma/backfill-multi-course.ts"
```
(Clone script calls this with `BACKFILL_PRESERVE_COLLEGE_IDS=1`.)

### 4. Documentation

Update [`deploy/DISHA_LOCAL_DEV.md`](deploy/DISHA_LOCAL_DEV.md):

- Add **“Populate DISHA from legacy dev data”** section after one-time setup
- Prerequisites: both DBs running (`npm run db:up` + `npm run db:disha:stack:up`)
- Command: `npm run db:disha:import-legacy`
- Note: replaces current DISHA seed data; legacy DB is never written to
- After import: `cd api && npm run dev:disha`, log in with **legacy admin credentials** (not `admin@disha.local` unless that user exists in legacy data)
- Admin scope: select the college that has the PGDM course (likely ASM if legacy used that name)

No `deploy/CHANGES.md` entry — local-dev tooling only, no VPS/runtime deploy impact.

## Execution order (what you will run)

```powershell
npm run db:up                          # legacy 5433
npm run db:disha:stack:up              # disha 5435 + cloudbeaver
npm run db:disha:migrate               # ensure multi-course schema
npm run db:disha:import-legacy         # wipe disha data → copy → backfill
cd api && npm run dev:disha
```

## Risks and mitigations

| Risk | Mitigation |
|------|------------|
| Legacy DB modified | Source is read-only `pg_dump` only |
| Wrong DB wiped | Hard-coded container/port guards in script |
| `course_id` uniqueness after backfill | All legacy rows share one PGDM course per entity type; matches single-program semantics |
| Admin login confusion | Docs: use legacy admin email/password from imported `admin_users` |
| `pg_dump` FK order errors | Postgres dump emits data in dependency order; `ON_ERROR_STOP=1` surfaces failures immediately |
| Empty legacy DB | Script prints 0-row warning; user runs legacy seed first |

## Out of scope

- Production cutover (already documented in [`deploy/DISHA_MULTI_COLLEGE_CUTOVER.md`](deploy/DISHA_MULTI_COLLEGE_CUTOVER.md))
- Creating MBA demo data on import (MBA course remains empty — fine for scope testing)
- Modifying legacy `docker-compose.yml` or any `.env` files
