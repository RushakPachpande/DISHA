---
name: Dual-college PGDM backfill
overview: Compatible legacy→DISHA import that keeps IBMR/IIBR, clones PGDM content onto both colleges, resets only student passwords to Test@1234, adds superadmin@disha.internal, runs seed-disha catalog, and leaves legacy (5433) and docker-compose untouched. Same stack ports (5435/6380/8979) for dev and later VPS DISHA beside legacy.
todos:
  - id: clone-backfill
    content: Implement BACKFILL_CLONE_PER_COLLEGE (clone + remap FKs per IBMR/IIBR PGDM; no ASM remap)
    status: completed
  - id: post-import-auth
    content: "Post-import: students→Test@1234 only; upsert superadmin@disha.internal / SuperAdmin@123; do not change legacy admin passwords or promote webadmin"
    status: completed
  - id: wire-import
    content: Default import-prod to clone mode; seed:catalog; verify per college/course; no docker-compose changes
    status: completed
  - id: seed-disha-admins
    content: Adjust seed-disha ensureAdmins so existing legacy admins keep role+password; ensure superadmin@disha.internal exists (catalog unchanged)
    status: completed
  - id: docs-migration
    content: Update database-migration.md, LOCAL_DEV.md, cutover docs, CHANGES.md (dev vs prod; ports; no dummy in prod)
    status: completed
isProject: false
---

# Compatible legacy → DISHA import (dual-college PGDM)

## Goals (locked)

1. **Compatible copy** of legacy production data into DISHA (dev first; same path later on VPS when tests pass).
2. **Students only:** password → `Test@1234`. All other users (admins / mentors / chairman) keep **legacy password hashes** unchanged.
3. **New DISHA super admin:** `superadmin@disha.internal` / `SuperAdmin@123` (`role: super_admin`). Do **not** promote or rewrite `webadmin@…` or other legacy admins.
4. **Catalog seed:** keep [`api/prisma/seed-disha.ts`](api/prisma/seed-disha.ts) additive IBMR/IPS courses, groups, settings, campus presets (current catalog behavior).
5. **Infra unchanged:** legacy stays on **5433** (separate container); **no docker-compose edits**. DISHA stays **Postgres 5435**, **Redis 6380**, **CloudBeaver 8979** — same on VPS so legacy can keep occupying its ports.

## Problem (data mapping)

Legacy PGDM was one combined event; IBMR/IIBR were for sorting. Current preserve-college backfill stamps shared content onto one primary course → IBMR students without quizzes/sessions. Force-ASM collapses everyone to ASM and breaks course-first filter (**PGDM → IBMR + IIBR**).

## Pipeline

```mermaid
flowchart TD
  dump["Legacy dump SQL read-only"]
  staging["Local induction-postgres 5433\nrestore only — never touch real legacy prod from this script"]
  disha["disha-induction-postgres 5435"]
  clone["BACKFILL_CLONE_PER_COLLEGE\nPGDM under IBMR + IIBR"]
  auth["Students Test@1234\n+ superadmin@disha.internal"]
  catalog["prisma:seed:catalog"]
  dummy["prisma:seed:dummy DEV only"]
  dump --> staging
  staging -->|"data-only copy"| disha
  disha --> clone --> auth --> catalog
  catalog -.-> dummy
```

**Never:** write to the source legacy prod DB; change docker-compose; run dummy on production.

## Implementation

### 1. Dual-college clone backfill

In [`api/prisma/backfill-multi-course.ts`](api/prisma/backfill-multi-course.ts):

- `BACKFILL_CLONE_PER_COLLEGE=1` (default for import). Mutually exclusive with `FORCE_ASM` / old broken `PRESERVE`.
- Keep student `collegeId` (IBMR / IIBR). Create `PGDM` under each college that has students.
- Template = entities with `courseId: null` after copy.
- For **each** college PGDM: clone groups, specializations, quizzes (+Q/options), activities (+links), reflections (+Q), assessments (+Q), attendance sessions (new `qrTokenHash`); assign that college’s students to that course; remap their attempts/records/scores/submissions to cloned IDs.
- Copy settings into `course_program_settings` per course.
- Delete leftover null-`courseId` templates after clones.
- Verify both IBMR/PGDM and IIBR/PGDM have content counts; no college/course mismatch on students.

Optional: `--force-asm` on import keeps old ASM sandbox path for emergency only.

### 2. Post-import auth transforms

Update [`api/prisma/post-import-prod-transforms.ts`](api/prisma/post-import-prod-transforms.ts):

| Action | Detail |
|--------|--------|
| Students | `updateMany` → bcrypt(`Test@1234`) |
| Legacy admins | **unchanged** (no role promote, no password change) |
| New user | Upsert `superadmin@disha.internal`, password `SuperAdmin@123`, `role: super_admin`, `isActive: true` |

- Remove webadmin → `super_admin` promotion.
- Guard: refuse unless `DATABASE_URL` targets DISHA (`:5435` / `disha_induction`). Allow running during VPS DISHA cutover (do not block solely on `NODE_ENV=production` if DISHA URL is correct — or gate with an explicit `DISHA_IMPORT_OK=1` for prod DISHA). Prefer **DISHA-URL guard + explicit allow flag for production NODE_ENV** so accidental runs against wrong DBs stay blocked.
- Drop ASM/PGDM-only summary; print IBMR/IIBR student counts instead.

### 3. Import orchestrator

Update [`scripts/import-prod-to-disha.mjs`](scripts/import-prod-to-disha.mjs):

1. Restore dump → local **5433** (unless `--skip-restore`).
2. Migrate DISHA schema on **5435**.
3. Wipe DISHA data tables (not `_prisma_migrations`).
4. Data-only copy 5433 → 5435 (read-only on staging relative to original dump file).
5. `BACKFILL_CLONE_PER_COLLEGE=1`.
6. Post-import auth (students + new superadmin).
7. `npm run prisma:seed:catalog` (default; `--skip-catalog` available).
8. Verify: students/quizzes/sessions **per college/course**; confirm `superadmin@disha.internal` exists.

**Do not** call `seed:dummy` from the orchestrator.

### 4. seed-disha.ts

Keep current **CATALOG / groups / settings / campus presets**.

Adjust `ensureAdmins` only as needed for compatibility:

- If admin email **already exists** (from legacy copy): leave **password hash and role** untouched (may still ensure `isActive: true`).
- Upsert **`superadmin@disha.internal`** with `SuperAdmin@123` / `super_admin` (create if missing; if somehow present, keep password unless we intentionally refresh only this seeded account).
- Stop forcing `webadmin@nextgeninnov8.com` → `super_admin` on every catalog run (conflicts with “keep legacy users as is”). Prefer: create webadmin/chairman **only when missing** (dev empty DB), never overwrite role/password when present.

### 5. Ports / compose (docs only — no file changes)

| Service | Host port |
|---------|-----------|
| Legacy Postgres | **5433** (unchanged) |
| DISHA Postgres | **5435** |
| DISHA Redis | **6380** |
| DISHA CloudBeaver | **8979** |

Same mapping on VPS so legacy can keep 5432/6379/etc. **No docker-compose edits** in this work.

### 6. Dev vs production

**Dev (after implement):**

```powershell
npm run db:import-prod -- --sql=.\legacy-db.sql
cd api
npm run prisma:seed:dummy   # optional — MBA/MCA test data only
```

**Production cutover (later):** dump legacy read-only → load into DISHA → clone backfill → post-import auth → `seed:catalog` only. **Never** dummy seed.

### 7. Docs

- [`to-do/database-migration.md`](to-do/database-migration.md) — active Dev vs Prod checklist (auth + dual-college + ports).
- [`deploy/LOCAL_DEV.md`](deploy/LOCAL_DEV.md), [`deploy/DISHA_MULTI_COLLEGE_CUTOVER.md`](deploy/DISHA_MULTI_COLLEGE_CUTOVER.md) — replace ASM-as-default narrative; document superadmin credentials (names only in runbooks; no secrets in git beyond existing example pattern if needed).
- [`deploy/CHANGES.md`](deploy/CHANGES.md) — VPS steps when shipping.

## Out of scope

- Docker Compose / port remapping.
- Writing to live legacy prod (dump is input only).
- Course-first filter UI (already done).
- In-place rewrite of current ASM-only DISHA without re-import.
