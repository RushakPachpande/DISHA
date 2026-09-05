---
name: Prod Dump DISHA Import
overview: Add a root CLI `npm run db:import-prod -- --sql=<path>` that restores a legacy pg_dump into local staging (5433), copies data into DISHA (5435), remaps all students to ASM→PGDM, resets only student passwords to Test@1234, and promotes webadmin to super_admin without changing any admin/mentor/chairman passwords.
todos:
  - id: fix-catalog-admins
    content: Fix seed-disha ensureAdmins to not overwrite existing password hashes
    status: completed
  - id: post-transforms
    content: Add api/prisma/post-import-prod-transforms.ts (student Test@1234, webadmin super_admin)
    status: completed
  - id: orchestrator
    content: Add scripts/import-prod-to-disha.mjs orchestrator + root db:import-prod
    status: completed
  - id: docs
    content: Document import flow in LOCAL_DEV.md
    status: completed
  - id: verify
    content: Dry-run then real import smoke with --sql=legacy-db.sql (verify student hash + webadmin role)
    status: completed
isProject: false
---

# Import prod dump → DISHA with ASM/PGDM + student password reset

## Goal

One command (flag style like reconcile):

```powershell
npm run db:import-prod -- --sql="D:\path\induction_YYYYMMDD.sql"
npm run db:import-prod -- --sql=".\legacy-db.sql" --dry-run
```

**Transforms (on DISHA after load):**
- Every **student** → `password_hash` = bcrypt(`Test@1234`) (cost 10, same as app)
- `webadmin@nextgeninnov8.com` → `role = super_admin` (**password hash unchanged**)
- All students → college **ASM** + course **PGDM** (existing `BACKFILL_FORCE_ASM_PGDM`)
- Admins / mentors / chairman → passwords untouched

**Does not touch:** production VPS, or DISHA Redis/CloudBeaver config.

## Why staging on 5433

A full `pg_dump` SQL matches the **legacy** schema. DISHA (5435) has extra columns/tables. Restore the dump into local **`induction-postgres` (5433)** first (same as [`deploy/CLONE_PROD_TO_DEV.md`](deploy/CLONE_PROD_TO_DEV.md)), then `pg_dump --data-only` into DISHA. This **wipes only the local legacy clone** on 5433 — not production.

```mermaid
flowchart TD
  sql["--sql path dump"]
  legacy["Local induction-postgres 5433\nwipe + restore dump"]
  copy["data-only copy → DISHA 5435"]
  backfill["BACKFILL_FORCE_ASM_PGDM"]
  xform["Students password Test@1234\nwebadmin → super_admin"]
  sql --> legacy --> copy --> backfill --> xform
```

## Implementation

### New orchestrator: [`scripts/import-prod-to-disha.mjs`](scripts/import-prod-to-disha.mjs)

Flags:
- `--sql=<path>` (required) — absolute or relative path to `.sql` dump
- `--dry-run` — print steps only
- `--skip-restore` — skip 5433 restore (reuse already-loaded local legacy)
- `--skip-catalog` — do not run `prisma:seed:catalog` after (default: **run catalog** so IBMR/IPS stay available; ASM PGDM data preserved by additive seed)

Hard guards (fail fast):
- Refuse if `DATABASE_URL` / args look like remote/prod hosts
- Require containers `induction-postgres` and `disha-induction-postgres` running + healthy
- Require `--sql` file exists and size > 0

Steps:
1. **Preflight** — containers, SQL path, print student count warning if staging empty after restore
2. **Restore to legacy 5433** (unless `--skip-restore`):
   - `DROP DATABASE induction` / `CREATE DATABASE induction` via `docker exec`
   - Stream SQL into container (`cmd.exe /c "docker exec -i … psql … < file"` on Windows — same pattern as CLONE_PROD_TO_DEV)
3. **Migrate DISHA** — `npm run db:migrate`
4. **Wipe DISHA data** — `TRUNCATE … CASCADE` all public tables except `_prisma_migrations` (same as former clone script)
5. **Copy** — `pg_dump --data-only --exclude-table=_prisma_migrations` from induction → `psql` into disha (via temp file + `docker cp`, proven approach)
6. **Backfill** — `BACKFILL_FORCE_ASM_PGDM=1 npm run prisma:backfill-multi-course --prefix api`
7. **Post-transforms on DISHA** (new small script, see below)
8. **Catalog** (unless `--skip-catalog`) — `npm run prisma:seed:catalog --prefix api`  
   Note: catalog seed currently **resets** chairman/webadmin passwords. Change catalog seed so webadmin/chairman upsert **role/active only when preserving passwords** — or run a targeted SQL promote **after** catalog and **stop catalog from overwriting webadmin password**.

### Fix catalog seed password overwrite

[`api/prisma/seed-disha.ts`](api/prisma/seed-disha.ts) currently re-hashes chairman/webadmin on every run. Update `ensureAdmins`:
- If admin **exists**: update `role` + `isActive` only (**do not** change `passwordHash`)
- If admin **missing**: create with the documented default passwords

That way import + catalog keep legacy webadmin password while still promoting `super_admin`.

### New post-import transform: [`api/prisma/post-import-prod-transforms.ts`](api/prisma/post-import-prod-transforms.ts)

Run against DISHA only (guard `:5435` / `disha_induction`):

```ts
// 1) bcrypt.hash('Test@1234', 10) → updateMany students
// 2) admin_users: where email = webadmin@… → role super_admin (no password change)
// 3) print counts: students updated, webadmin role before/after
```

Called by the orchestrator after backfill (before or after catalog; with catalog password fix, order: backfill → transforms → catalog).

### npm scripts

**Root [`package.json`](package.json):**
```json
"db:import-prod": "node scripts/import-prod-to-disha.mjs"
```

**API** — no new public wipe scripts; only:
```json
"prisma:post-import-prod": "tsx prisma/post-import-prod-transforms.ts"
```
(orchestrator invokes this; optional manual re-run)

### Docs

Update [`deploy/LOCAL_DEV.md`](deploy/LOCAL_DEV.md) with a short “Import a prod dump” section:
- Prerequisites: both Docker stacks up
- Example command with `--sql`
- Login: students `Test@1234`; admins/mentors/chairman = **legacy passwords**; webadmin = legacy password + `super_admin`
- Scope: select **ASM → PGDM**
- Warning: wipes local 5433 clone + DISHA data; never production

## Out of scope

- Changing mentor/chairman/admin passwords
- Re-adding dual-profile `.env.disha`
- Editing real `.env` files
- Running against VPS
