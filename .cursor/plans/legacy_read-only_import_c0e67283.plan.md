---
name: Legacy read-only import
overview: Remove all automated paths that DROP/wipe the legacy `induction` database. `db:import-prod` will only read from `induction-postgres` (pg_dump data-only) and write to DISHA. Update runbooks so `--skip-restore` is gone and legacy is always treated as read-only.
todos:
  - id: strip-restore
    content: Remove restoreLegacy / DROP / --sql / --skip-restore from import-prod-to-disha.mjs; legacy read-only copy only
    status: completed
  - id: update-docs
    content: Update VPS setup, LOCAL_DEV, database-migration, CHANGES, CLONE_PROD banner; remove skip-restore warnings
    status: completed
isProject: false
---

# Make legacy import strictly read-only

## Problem

[`scripts/import-prod-to-disha.mjs`](scripts/import-prod-to-disha.mjs) still contains `restoreLegacy()`, which runs `DROP DATABASE IF EXISTS induction` / `CREATE DATABASE` on `induction-postgres` unless `--skip-restore` is passed. That is unsafe on VPS and violates “legacy is read-only” for both environments.

## Change (concrete)

### 1. Strip wipe/restore from the import orchestrator

In [`scripts/import-prod-to-disha.mjs`](scripts/import-prod-to-disha.mjs):

- **Delete** `restoreLegacy()` entirely (including `DROP DATABASE`, `CREATE DATABASE`, terminate backends, and streaming `.sql` into legacy).
- **Remove** `--skip-restore` and `--sql=` handling (no longer needed).
- **Keep** (DISHA-only writes):
  - migrate DISHA
  - `wipeDishaData()` (truncate DISHA tables only — not legacy)
  - `copyData()` via `pg_dump --data-only` from `induction-postgres` → load into DISHA (read-only on legacy)
  - clone-per-college backfill, post-import auth, catalog seed, verify
- **Keep** `--skip-catalog`, `--force-asm`, `--dry-run`
- Update header comment: “Never writes to legacy / induction-postgres. Source is live data in the legacy container (read-only dump).”

New default usage:

```bash
npm run db:import-prod
npm run db:import-prod -- --dry-run
npm run db:import-prod -- --skip-catalog
```

If someone passes `--sql=` or `--skip-restore`, print a one-line note that those flags were removed (legacy is never restored by this script) and continue (or ignore).

### 2. Docs / cheat sheets

Update to remove “Critical: never omit `--skip-restore`” and any instruction that restores into legacy:

- [`deploy/DISHA_FRESH_VPS_SETUP.md`](deploy/DISHA_FRESH_VPS_SETUP.md)
- [`deploy/DISHA_FRESH_VPS_SETUP.txt`](deploy/DISHA_FRESH_VPS_SETUP.txt)
- [`deploy/LOCAL_DEV.md`](deploy/LOCAL_DEV.md)
- [`to-do/database-migration.md`](to-do/database-migration.md)
- [`deploy/CHANGES.md`](deploy/CHANGES.md) — short entry: import no longer drops legacy

State clearly:

- Dev and prod: `npm run db:import-prod` only **reads** legacy and **writes** DISHA.
- Loading a `.sql` dump into local `induction-postgres` (if desired) is **manual operator work**, not automated by this repo’s import script.
- Leave [`deploy/CLONE_PROD_TO_DEV.md`](deploy/CLONE_PROD_TO_DEV.md) as a **manual** local procedure only; add a one-line banner that it is not wired to any npm script and must never be run against VPS legacy. Do not add new automation for DROP.

### 3. Out of scope (unchanged)

- Dev-only **prune** scripts (already allowed).
- DISHA truncate inside import (`wipeDishaData`) — required to reload DISHA; does not touch legacy.
- [`deploy/DATABASE_BACKUP_RESTORE.md`](deploy/DATABASE_BACKUP_RESTORE.md) disaster-recovery restore of legacy — manual ops doc, not part of `db:import-prod`.

## Dev workflow after change

1. Ensure local `induction-postgres` already has the data you want (from a prior manual load or existing clone).
2. Ensure DISHA stack is up.
3. `npm run db:import-prod` → read-only copy into DISHA + backfill + auth + catalog.
4. Optional: `cd api && npm run prisma:seed:dummy`
