---
name: Production Postgres Backup
overview: Add a VPS-only backup script (Docker `pg_dump`, no Prisma seed/wipe) that writes a dated folder with an additive CloudBeaver SQL file, JSON for a Prisma restore script, and a custom-format dump as last-resort exact restore. You run every command; this work will not seed, migrate, or delete data.
todos:
  - id: backup-sh
    content: Add deploy/scripts/backup-induction-postgres.sh (docker pg_dump -Fc, additive SQL, JSON tables, MANIFEST) writing to /var/backups/pgdm-induction/
    status: completed
  - id: restore-ts
    content: "Add api/prisma/restore-from-backup.ts: dry-run, confirm, natural-key remap upserts, optional --emit-sql; npm script prisma:restore-backup"
    status: completed
  - id: deploy-notes
    content: Append deploy/CHANGES.md with VPS backup/restore commands (no migrate/seed run)
    status: completed
isProject: false
---

# Production Postgres backup and additive restore

The danger is [`api/prisma/seed.ts`](api/prisma/seed.ts): it prints a wipe warning, then `deleteMany()` on students, quizzes, groups, admins, settings, and related rows, then recreates groups/specializations with **new UUIDs**. A naive `INSERT` of the old rows then fails (or leaves students pointing at deleted group IDs) because seed `G01` is a different id than backup `G01`.

Seed is a **partial** wipe. It does not call `deleteMany` on activities, reflections, mentor dashboard fields, or audit events. Deleting students/groups still **cascade-deletes** many children (attendance, attempts, group-linked evaluations/scores/submissions, reflection submissions). Activity rows and mentor field definitions can remain. The restore still dumps **all** public tables and inserts missing rows; remapping groups by `code` is what reconnects restored students (and any restored group-linked rows) to the live seed groups.

VPS clone path is either `/var/www/html/PGDM` ([`deploy/README.md`](deploy/README.md)) or `/var/www/html/PGDM2026` ([`VPS_API_DEPLOYMENT.md`](VPS_API_DEPLOYMENT.md)). Use whichever exists on the box; backups always go to `/var/backups/pgdm-induction/` so they are outside the app tree.

This plan gives you a **read-only dump** you run on the VPS, plus two restore paths that **never DROP/TRUNCATE** unless you explicitly choose the last-resort `pg_restore --clean` (documented only; not the default).

```mermaid
flowchart TD
  prodDb["induction-postgres Docker"]
  backupSh["backup-induction-postgres.sh"]
  folder["/var/backups/pgdm-induction/TIMESTAMP/"]
  sqlFile["induction_data_additive.sql"]
  jsonDir["tables/*.json"]
  dumpFile["induction.dump"]
  tsRestore["prisma/restore-from-backup.ts"]
  cloudbeaver["CloudBeaver SQL editor"]
  prismaCmd["npx tsx prisma/restore-from-backup.ts"]

  prodDb -->|"pg_dump / COPY json_agg READ ONLY"| backupSh
  backupSh --> folder
  folder --> sqlFile
  folder --> jsonDir
  folder --> dumpFile
  sqlFile --> cloudbeaver
  jsonDir --> tsRestore
  tsRestore --> prismaCmd
  prismaCmd -->|"upsert + remap FKs; no delete"| prodDb
```

I will **not** run `prisma:seed`, `prisma migrate deploy`, `db:reset`, `TRUNCATE`, or any dump/restore against your database. After the files exist, you follow the commands below.

---

## What will be added (repo)

- [`deploy/scripts/backup-induction-postgres.sh`](deploy/scripts/backup-induction-postgres.sh) — the only command you run **before** seeding. Uses `docker exec induction-postgres` only (no Prisma). Writes under `/var/backups/pgdm-induction/`, **outside** the git tree, so a later `rm` of the app cannot delete the backup.
- [`api/prisma/restore-from-backup.ts`](api/prisma/restore-from-backup.ts) — additive merge restore. Committed **without** production data. Reads JSON from a backup folder you pass in.
- npm script on [`api/package.json`](api/package.json): `"prisma:restore-backup": "tsx prisma/restore-from-backup.ts"` so you can run `npx tsx prisma/restore-from-backup.ts <dir>` (Prisma has no `db restore`; this is the equivalent). **Not** wired as `prisma db seed` — seed still wipes.
- A short entry in [`deploy/CHANGES.md`](deploy/CHANGES.md) pointing at the script. No new env vars, no migration.

Backup **data** stays on the VPS only (PII, password hashes). Do not commit the dated folder.

---

## Backup folder layout (produced on the VPS)

`/var/backups/pgdm-induction/YYYY-MM-DD-HHMMSS/`

- `induction.dump` — Postgres custom format. Last-resort **exact** snapshot (`pg_restore --clean`). Not for CloudBeaver.
- `induction_data_additive.sql` — data-only `INSERT ... ON CONFLICT DO NOTHING`. No `DROP`/`TRUNCATE`. Runnable in CloudBeaver **or** `npx prisma db execute --file ...`.
- `tables/<table>.json` — one JSON array per public table except `_prisma_migrations`. Input for the `.ts` restore.
- `MANIFEST.txt` — timestamp, db name, row counts, commands used.

Credentials: script reads `POSTGRES_USER` / `POSTGRES_DB` from the **running container** (`docker exec ... printenv`). It never opens `.env` files. Default container is `induction-postgres` (see [`docker-compose.yml`](docker-compose.yml): host `127.0.0.1:5433`, db/user `induction`).

---

## Why two restore tools

**SQL (`ON CONFLICT DO NOTHING`)** skips a row if **any** unique key already exists (id, email, group `code`, etc.). After seed, backup groups collide on `code` (`G01`) and are skipped; backup students still reference **old** group UUIDs → FK errors or orphaned `group_id`. Use this SQL when tables are **empty** (wipe without a successful re-seed) or when ids still match.

**TS restore (the one that undoes a successful seed)** upserts catalog rows by **natural key** and remaps children:

- `groups` by `code` (keep the live `G01` id, remember backup id → live id)
- `specializations` / `colleges` by `name`
- `admin_users` by `email` (keeps the admin you just typed in seed; also inserts other backup admins)
- `system_settings` by `key` (skip if present — do not overwrite live settings)
- `students` by `email`, with remapped `group_id` / `specialization_id` / `college_id`
- quizzes, attempts, attendance, activities, reflections, etc. by primary key (`create` if missing, skip if present)

Rows that exist only in the live DB (seed Practice Quiz, new admin) **stay**. Rows that exist only in the backup **are inserted**. Nothing is deleted.

`--dry-run` prints counts and does not write. A typed `RESTORE` confirmation is required for a real run (same idea as seed’s `y/N`).

`--emit-sql` can write a **remapping** SQL file into the backup folder if you prefer CloudBeaver after a seed wipe (students `INSERT` with `group_id = (SELECT id FROM groups WHERE code = ...)`).

---

## Steps you will run (I will not run these)

### A. Backup (do this while production data is still intact, before seed)

SSH to the VPS. Confirm Postgres is the Induction container, not LevelUP (`5432`):

```bash
docker ps --filter name=induction-postgres
docker exec induction-postgres pg_isready -U induction -d induction
```

`pg_isready` only checks that Postgres accepts connections. It does not dump or change data.

From the repo (after `git pull` so the new script exists):

```bash
cd /var/www/html/PGDM   # or /var/www/html/PGDM2026 — whichever clone exists
sudo mkdir -p /var/backups/pgdm-induction
sudo chown "$USER":"$USER" /var/backups/pgdm-induction
bash deploy/scripts/backup-induction-postgres.sh
```

What the script does:

1. `mkdir` a dated directory under `/var/backups/pgdm-induction/`.
2. `docker exec induction-postgres pg_dump -Fc -U … -d …` → `induction.dump` (binary; not SQL).
3. `docker exec … pg_dump --data-only --column-inserts --exclude-table=_prisma_migrations` then append `ON CONFLICT DO NOTHING` → `induction_data_additive.sql`.
4. Per-table `SELECT json_agg(row_to_json(t))` via `psql` inside the container → `tables/*.json` (read-only).
5. Writes `MANIFEST.txt` and prints the folder path.

Confirm:

```bash
ls -lh /var/backups/pgdm-induction/<timestamp>/
du -sh /var/backups/pgdm-induction/<timestamp>
```

If `induction.dump` is 0 bytes or missing, **stop** — do not seed.

Optional extra (media files are not in Postgres):

```bash
tar -C /var/www/html/PGDM/api -czf /var/backups/pgdm-induction/<timestamp>/media.tgz media
```

### B. Seed (only if you still intend to; backup first)

```bash
cd /var/www/html/PGDM/api
npm run prisma:seed
```

This **deletes** core production rows, then creates 1 admin, 10 groups, 5 specializations, default settings, 1 draft Practice Quiz. It is interactive (`Continue and wipe the database?`). Do not run `npm run db:reset` (`prisma migrate reset --force` drops the schema).

### C. If seed (or anything else) removed data — restore (pick one)

**C1 — Preferred after a successful seed (keep new admin + Practice Quiz, bring students/quizzes back):**

```bash
cd /var/www/html/PGDM/api
npx tsx prisma/restore-from-backup.ts --dry-run /var/backups/pgdm-induction/<timestamp>
npx tsx prisma/restore-from-backup.ts /var/backups/pgdm-induction/<timestamp>
```

`--dry-run` only reads JSON and prints what would be inserted. The second command applies upserts inside a transaction. It uses the API `DATABASE_URL` already on the VPS (port **5433**). It does not run migrations.

**C2 — CloudBeaver SQL (empty tables / same UUIDs):**

1. Open CloudBeaver (proxied at `/cloudbeaver/`).
2. Connect to Induction Postgres (`db:5432` inside Docker).
3. SQL Editor → load `induction_data_additive.sql` → execute.
4. If the file is too large, use `psql` instead (still additive, still no truncate):

```bash
docker exec -i induction-postgres psql -U induction -d induction \
  < /var/backups/pgdm-induction/<timestamp>/induction_data_additive.sql
```

Or from `api/`:

```bash
npx prisma db execute --file /var/backups/pgdm-induction/<timestamp>/induction_data_additive.sql
```

`prisma db execute` sends the SQL file to the database. It does not migrate or seed.

If this SQL errors on `groups_code_key` / student `group_id` after seed, use **C1** (or `--emit-sql` remapping SQL), not this file.

**C3 — Exact snapshot (throws away everything after the backup, including seed rows):**

Only if you want the DB **identical** to dump time:

```bash
docker exec -i induction-postgres pg_restore -U induction -d induction --clean --if-exists \
  < /var/backups/pgdm-induction/<timestamp>/induction.dump
```

`--clean` drops/recreates objects as needed to match the dump. This **is** destructive of post-backup rows. Then, only if schema is behind the code:

```bash
cd /var/www/html/PGDM/api
npx prisma migrate deploy
```

Do not combine “fresh seed” and `--clean` restore blindly.

### D. After a restore

```bash
pm2 restart induction-api    # pick up consistent DB; no schema change required for C1/C2
```

Spot-check in CloudBeaver: `SELECT count(*) FROM students;`, groups, quizzes.

---

## Commands I will not run

- `npm run prisma:seed` / `npx prisma db seed`
- `npm run db:reset` / `prisma migrate reset`
- `npx prisma migrate deploy` (unless you later ask, on the VPS, yourself)
- `pg_restore --clean`, `TRUNCATE`, volume wipe
- Any dump against your live DB from this chat

---

## Implementation notes

- Exclude `_prisma_migrations` from data restore so Prisma’s migration history stays authoritative.
- Disable FK checks only while inserting the **simple** SQL (`session_replication_role = replica`), then set it back; unique constraints still apply (`ON CONFLICT DO NOTHING`).
- TS restore insert order follows FKs: settings → specializations/colleges/groups → admins/videos → students → quizzes/questions/options → attendance → attempts/responses → activities/evaluations → mentor dashboard → reflections → sessions/audit.
- Confirmation prompt + `--dry-run` on the TS file so it cannot be an accidental wipe.
- Postgres 16 image has no `pg_dump --on-conflict-do-nothing` (that is PG 17); we post-process `INSERT` lines.
