# Database Backup and Restore

How to take a backup of the Induction Postgres database on the VPS, and how to get data
back if something deletes it.

Covers the database only. Uploaded files under `api/media/` are not included; no script
touches them, so they are backed up separately if you ever need to.

To copy production into **local Docker** for testing (dump → copy to this PC → restore), use
[`CLONE_PROD_TO_DEV.md`](CLONE_PROD_TO_DEV.md). That workflow does not use the VPS backup
script in this folder.

---

## Quick reference

```bash
# BACK UP — run before anything that can delete data
cd /var/www/html/PGDM            # or /var/www/html/PGDM2026
bash deploy/scripts/backup-induction-postgres.sh

# RESTORE — preview first, then apply
cd /var/www/html/PGDM/api
npx tsx prisma/restore-from-backup.ts --dry-run /var/backups/pgdm-induction/<timestamp>
npx tsx prisma/restore-from-backup.ts           /var/backups/pgdm-induction/<timestamp>
```

Backups are written to `/var/backups/pgdm-induction/<YYYY-MM-DD-HHMMSS>/`.

---

## When to take a backup

Take one **immediately before** any of these:

- Destructive wipe seed is archived at `api/prisma/archive/wipe-seed.ts` (not an npm script). It deletes students, groups, admins, quizzes, and settings if run manually.
- Any `DELETE` or `UPDATE` you type by hand in CloudBeaver or `psql`
- `npx prisma migrate deploy` when the migration drops or rewrites a column
- Restoring an older backup (so you can undo the restore itself)
- Any time you are about to try something on production you have not tried before

Taking a backup is safe to repeat as often as you like. It only reads from the database,
and each run creates its own timestamped folder, so a new backup never overwrites an old
one.

---

## One-time setup

Create the backup folder and give your user ownership. Run this once per VPS.

```bash
sudo mkdir -p /var/backups/pgdm-induction
sudo chown "$USER":"$USER" /var/backups/pgdm-induction
```

`/var/backups` sits outside the application directory, so deleting or re-cloning the app
cannot delete your backups.

---

## Part 1 — Take a backup

### Step 1. Confirm you are on the right database

```bash
docker ps --filter name=induction-postgres
```

Shows the Induction Postgres container and whether it is running. Induction uses host port
**5433**; LevelUP uses **5432**. If this prints nothing, the container is not running and
there is nothing to back up.

```bash
docker exec induction-postgres pg_isready -U induction -d induction
```

Asks Postgres whether it is accepting connections. It reads nothing and changes nothing.
Expect `accepting connections`.

### Step 2. Run the backup

```bash
cd /var/www/html/PGDM          # or /var/www/html/PGDM2026 — whichever clone exists
git pull                        # only needed if the script is not there yet
bash deploy/scripts/backup-induction-postgres.sh
```

The script runs `pg_dump` and `SELECT` only. It never seeds, migrates, or deletes. It
prints the destination folder when it finishes.

What it does, in order:

1. Creates `/var/backups/pgdm-induction/<timestamp>/`
2. `pg_dump -Fc` — a complete binary snapshot of the whole database into `induction.dump`
3. `pg_dump --data-only --column-inserts` — every row as an `INSERT`, then appends
   `ON CONFLICT DO NOTHING` to each one, into `induction_data_additive.sql`
4. One `SELECT json_agg(...)` per table into `tables/<table>.json`
5. Writes `MANIFEST.txt` with row counts

Tables are discovered from the live database, so a table added by a future migration is
picked up automatically with no change to the script.

### Step 3. Verify the backup before you trust it

```bash
ls -lh /var/backups/pgdm-induction/<timestamp>/
cat    /var/backups/pgdm-induction/<timestamp>/MANIFEST.txt
```

Check that `induction.dump` is **not** 0 bytes, and that the row counts in `MANIFEST.txt`
look like the real numbers you expect (students, quiz attempts, and so on).

Optionally confirm the binary dump is readable and complete:

```bash
docker exec -i induction-postgres pg_restore --list < /var/backups/pgdm-induction/<timestamp>/induction.dump | head
```

`--list` only prints the table of contents inside the dump. It restores nothing.

**If the dump is empty or the counts look wrong, stop. Do not run the hazardous command.**

### What is in the folder

| File | What it is | Used for |
|---|---|---|
| `induction.dump` | Complete binary snapshot (schema + all data) | Exact rollback, Option C |
| `induction_data_additive.sql` | Every row as `INSERT ... ON CONFLICT DO NOTHING` | CloudBeaver, Option B |
| `tables/<table>.json` | One JSON array per table | Input for Option A |
| `MANIFEST.txt` | Timestamp, database, row counts | Verification |

These files contain student personal data and password hashes. Keep them under
`/var/backups`, never in the repository, and never anywhere world-readable.

---

## Part 2 — Restore

### Choose the right option

| Your situation | Use |
|---|---|
| Rows were deleted. You want them back and want to keep anything created since. | **Option A** |
| Tables are empty, ids untouched, and you would rather work in CloudBeaver. | **Option B** |
| You want the database exactly as it was at backup time, discarding everything since. | **Option C** (destructive) |

Option A is the normal choice. Options A and B only ever **insert** rows — they never
delete or overwrite. Option C throws away everything created after the backup.

---

### Option A — Additive restore (recommended)

Brings back missing rows and leaves everything else alone. It reconnects restored data
even when a re-seed recreated groups and specializations under new ids.

**Step 1 — Preview. This only reads; it writes nothing.**

```bash
cd /var/www/html/PGDM/api
NODE_ENV=production npx tsx prisma/restore-from-backup.ts --dry-run /var/backups/pgdm-induction/<timestamp>
```

You get a table per table name showing `insert` (rows that would be added) and `present`
(rows already in the database). Read it before continuing:

- `insert` counts roughly match what you lost → good, proceed
- everything shows `present` and `Rows to insert: 0` → nothing is missing; the database
  already has this data, and there is nothing to do
- a **"Skipped, ambiguous"** list appears → resolve those rows first. An ambiguous group
  or student can make the real run fail on a foreign key. Nothing is written when that
  happens, but the restore will not complete until it is sorted out.

**Step 2 — Apply.**

```bash
NODE_ENV=production npx tsx prisma/restore-from-backup.ts /var/backups/pgdm-induction/<timestamp>
```

It asks you to type `RESTORE` to continue. Anything else cancels. All inserts run inside a
single transaction, so either everything applies or nothing does.

Equivalent npm script:

```bash
npm run prisma:restore-backup -- /var/backups/pgdm-induction/<timestamp>
```

**Step 3 — Restart the API.**

```bash
pm2 restart induction-api
```

No migration is needed; the schema did not change.

---

### Option B — Additive SQL in CloudBeaver

Use when the tables are empty and the ids were never regenerated. Same additive
guarantee, but it cannot rewrite ids, so it is the wrong tool after a re-seed.

1. Open CloudBeaver at `https://api.pgdminduction.nextgeninnov8.com/cloudbeaver/`
2. Connect to **Induction Postgres**
3. Open the SQL editor, load `induction_data_additive.sql` from the backup folder, run it

If the file is too large for the editor, run it from the shell instead:

```bash
docker exec -i induction-postgres psql -U induction -d induction \
  < /var/backups/pgdm-induction/<timestamp>/induction_data_additive.sql
```

This pipes the file into Postgres. Every statement is an `INSERT ... ON CONFLICT DO
NOTHING`; the file contains no `DROP`, `TRUNCATE`, or `DELETE`.

If it fails on a duplicate group code or a student's `group_id`, the ids no longer line
up. Use Option A instead, or generate a pre-resolved file:

```bash
cd /var/www/html/PGDM/api
NODE_ENV=production npx tsx prisma/restore-from-backup.ts --emit-sql /var/backups/pgdm-induction/<timestamp>
```

That writes `restore_remapped.sql` into the same backup folder with all ids already
pointing at the live rows. Run that file in CloudBeaver instead. Regenerate it if the
database changes before you run it.

---

### Option C — Exact snapshot (destructive)

Only when you want the database returned to exactly how it was, and you accept losing
everything created after the backup.

```bash
docker exec -i induction-postgres pg_restore -U induction -d induction --clean --if-exists \
  < /var/backups/pgdm-induction/<timestamp>/induction.dump
```

`--clean` drops and recreates objects so the result matches the dump. `--if-exists`
prevents errors for objects that are not there. **Anything added since the backup is
gone.**

Take a fresh backup first, so this step itself can be undone.

Then, only if the code has migrations newer than the dump:

```bash
cd /var/www/html/PGDM/api
npx prisma migrate deploy
pm2 restart induction-api
```

---

## What a restore will and will not bring back

**Will:**

- Every row that was deleted, with its original id
- Child records that were cascade-deleted (attendance, attempts, responses, reflection
  submissions, evaluation lines) reattached to the right parents
- Students reconnected to the correct group even when a re-seed gave that group a new id

**Will not:**

- Revert a row that still exists but whose values were changed. Options A and B never
  overwrite. The old values are still in the backup files if you need to apply them by
  hand.
- Restore settings that a wipe seed recreated. The archived wipe seed deletes all
  `system_settings` and recreates the same keys with **default** values, so the keys exist
  and the restore skips them. If your settings were customised, compare
  `tables/system_settings.json` against the live table and fix them manually.

Rows created after the backup are always kept, so you can review them and decide what to
do with them.

---

## Troubleshooting

**`container 'induction-postgres' is not running`** — start it from the repository root
with `docker compose up -d db`, then take the backup.

**`cannot create /var/backups/pgdm-induction`** — the one-time setup was not done. Run the
`sudo mkdir` and `sudo chown` from above.

**`induction.dump is empty`** — the dump failed. Check the container name and that
Postgres is healthy. Do not treat that folder as a backup and do not proceed.

**`Backup folder not found`** during restore — pass the full path to the timestamped
folder, not the parent. It must be the folder that contains `tables/`.

**`Restore needs an interactive terminal`** — the confirmation prompt requires a real
terminal. Run it directly in your SSH session, not through a pipe or a script.

**Restore fails on a foreign key** — the dry run will have listed ambiguous rows. Nothing
was written. Resolve those rows, then run the dry run again.

---

## Rules

- Back up **before** the risky command, not after
- Always run `--dry-run` before a real restore
- Never run the archived wipe seed (`npx tsx prisma/archive/wipe-seed.ts`) on production unless you mean it, and never without
  a verified backup
- Never run `npx prisma migrate reset --force` on production — it drops the schema
- `pg_restore --clean` is the only command here that destroys data; treat it as a last
  resort
- Keep backups on `/var/backups`, out of the repository
- Backups currently live on the same disk as the database. Copying them to another machine
  or to object storage is the single biggest improvement you can make to recoverability.
