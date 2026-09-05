---
name: Legacy ASM Remap Import
overview: Copy data read-only from the local legacy induction DB (5433) into DISHA (5435), then remap every student from IBMR/IIBR onto ASM → PGDM while leaving all other rows and IDs unchanged so reports, heatmaps, and leaderboards stay identical.
todos:
  - id: backfill-force-asm
    content: "Update backfill-multi-course.ts: ASM target + BACKFILL_FORCE_ASM_PGDM mode (remap all students, assign entities, deactivate IBMR/IIBR)"
    status: completed
  - id: clone-script-mode
    content: Point clone-legacy-to-disha.mjs at FORCE_ASM_PGDM and extend college verification
    status: completed
  - id: docs-local-dev
    content: Update DISHA_LOCAL_DEV.md import section for ASM remap semantics
    status: completed
  - id: run-import
    content: Run db:disha:migrate + db:disha:import-legacy and verify counts vs legacy 5433
    status: completed
isProject: false
---

# Import legacy dev → DISHA with ASM/PGDM college remap

## Goal

Populate DISHA from the **local legacy dev database only** (`induction-postgres` / port **5433**). Production and the legacy DB stay untouched (read-only `pg_dump`). After copy, every student moves to **ASM → PGDM**; quizzes, attendance, reflections, activities, daily scores, and all other rows keep the same IDs and values.

Local legacy already matches the dump shape: **72 students** (13 IBMR, 58 IIBR, ASM empty). No restore of [`legacy-db.sql`](legacy-db.sql) into 5433.

```mermaid
flowchart LR
  legacy["Legacy Dev 5433\nread-only"]
  disha["DISHA 5435\nwipe + load"]
  remap["Backfill\nall students → ASM PGDM"]
  legacy -->|"pg_dump --data-only"| disha
  disha --> remap
  remap --> ui["Reports / heatmap / leaderboards unchanged"]
```

## What changes vs what stays

| Field / data | After import |
|---|---|
| Student `college_id` | All → ASM |
| Student `course_id` | All → ASM’s PGDM |
| Groups, quizzes, activities, reflections, assessments, attendance_sessions | `course_id` → ASM PGDM (was null in legacy) |
| Student IDs, attempts, scores, attendance records, reflections, daily performances, groups, questions, etc. | **Unchanged** (same UUIDs and values) |
| Legacy DB (5433) | **Never written** |

College label in filters/reports becomes ASM; numeric report content stays the same because underlying scores/records are identical.

## Implementation

### 1. Point backfill at ASM and force full college remap

Update [`api/prisma/backfill-multi-course.ts`](api/prisma/backfill-multi-course.ts):

- Change default college target from `IBMR` → **`ASM`** (aligns with [`deploy/DISHA_MULTI_COLLEGE_CUTOVER.md`](deploy/DISHA_MULTI_COLLEGE_CUTOVER.md)).
- Add mode **`BACKFILL_FORCE_ASM_PGDM=1`** (used by the clone script):
  1. `findOrCreate` college **ASM** (set `active: true`)
  2. `findOrCreate` course **PGDM** under that college
  3. `student.updateMany` — set **every** student’s `collegeId` + `courseId` to ASM / PGDM (including former IBMR/IIBR and null)
  4. Assign null-`courseId` groups, specializations, quizzes, activities, reflections, assessments, attendance_sessions to that PGDM course
  5. Copy `system_settings` → `course_program_settings` for that course
  6. Deactivate leftover colleges **IBMR** and **IIBR** (empty after remap; avoids wrong scope in the admin picker)
  7. Verify: 0 students missing `course_id`; 0 students not on ASM; student/attempt/attendance counts match pre-remap

Keep existing `BACKFILL_PRESERVE_COLLEGE_IDS=1` path for other uses; clone will not use it.

### 2. Switch clone script to force-ASM mode

Update [`scripts/clone-legacy-to-disha.mjs`](scripts/clone-legacy-to-disha.mjs):

- Call backfill with `BACKFILL_FORCE_ASM_PGDM=1` (remove `BACKFILL_PRESERVE_COLLEGE_IDS=1`).
- Keep hard guards: source = `induction-postgres` / 5433 only; target = `disha-induction-postgres` / 5435 only; no remote/prod URLs.
- Keep wipe of DISHA data tables (except `_prisma_migrations`), then data-only copy, then backfill.
- Extend verify output: student count by college (expect all under ASM), plus existing table counts.

**Note:** Wipe replaces the ASM/PGDM you created in the UI. Backfill recreates **ASM + PGDM** by name and remaps everyone there. Log in with **legacy** admin credentials after import.

### 3. Docs

Update [`deploy/DISHA_LOCAL_DEV.md`](deploy/DISHA_LOCAL_DEV.md) “Populate DISHA from legacy” section:

- Source is legacy **dev** 5433 only (read-only).
- Import remaps **all students to ASM → PGDM**; other data unchanged.
- After import, select **ASM → PGDM** in the program scope bar.

No `deploy/CHANGES.md` entry (local-dev tooling only).

Do **not** commit [`legacy-db.sql`](legacy-db.sql) (PII); leave it untracked / outside git.

## Execution (after you approve this plan)

```powershell
# Both DBs already up — confirm only
npm run db:disha:migrate
npm run db:disha:import-legacy
cd api && npm run dev:disha
```

Smoke-check: student count 72; all on ASM/PGDM; attendance/quiz/reflection/activity counts match legacy; admin heatmap/leaderboard/reports under ASM → PGDM match prior legacy numbers.

## Out of scope

- Restoring `legacy-db.sql` into 5433 (already has the same 72 students)
- Any write to production or changes to the legacy app
- Production cutover (still [`deploy/DISHA_MULTI_COLLEGE_CUTOVER.md`](deploy/DISHA_MULTI_COLLEGE_CUTOVER.md))
