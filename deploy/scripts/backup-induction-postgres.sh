#!/usr/bin/env bash
#
# Back up the Induction Postgres database running in Docker on the VPS.
#
# Read-only against the database: it runs pg_dump and SELECT only. It never
# seeds, migrates, truncates, or deletes anything.
#
# Usage:
#   bash deploy/scripts/backup-induction-postgres.sh
#
# Overridable:
#   CONTAINER=induction-postgres              container name
#   BACKUP_ROOT=/var/backups/pgdm-induction   parent folder for dated backups
#
# Produces $BACKUP_ROOT/<YYYY-MM-DD-HHMMSS>/
#   induction.dump                custom-format dump; exact snapshot for pg_restore
#   induction_data_additive.sql   data-only INSERT ... ON CONFLICT DO NOTHING (CloudBeaver)
#   tables/<table>.json           one JSON array per table; input for restore-from-backup.ts
#   MANIFEST.txt                  timestamp, database, row counts, commands used
#
# The output contains student PII and password hashes. It stays on the VPS.
# Do not commit it and do not copy it anywhere world-readable.

set -euo pipefail

CONTAINER="${CONTAINER:-induction-postgres}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/pgdm-induction}"

die() {
  echo "ERROR: $*" >&2
  exit 1
}

command -v docker >/dev/null 2>&1 || die "docker is not on PATH"

docker ps --format '{{.Names}}' | grep -qx "$CONTAINER" \
  || die "container '$CONTAINER' is not running (docker ps --filter name=$CONTAINER)"

PG_USER="$(docker exec "$CONTAINER" printenv POSTGRES_USER 2>/dev/null | tr -d '\r\n' || true)"
PG_DB="$(docker exec "$CONTAINER" printenv POSTGRES_DB 2>/dev/null | tr -d '\r\n' || true)"
PG_USER="${PG_USER:-induction}"
PG_DB="${PG_DB:-induction}"

docker exec "$CONTAINER" pg_isready -U "$PG_USER" -d "$PG_DB" >/dev/null \
  || die "Postgres in '$CONTAINER' is not accepting connections"

mkdir -p "$BACKUP_ROOT" 2>/dev/null || die "cannot create $BACKUP_ROOT — run: sudo mkdir -p $BACKUP_ROOT && sudo chown \"\$USER\":\"\$USER\" $BACKUP_ROOT"
[ -w "$BACKUP_ROOT" ] || die "$BACKUP_ROOT is not writable — run: sudo chown \"\$USER\":\"\$USER\" $BACKUP_ROOT"

STAMP="$(date +%F-%H%M%S)"
OUT="$BACKUP_ROOT/$STAMP"
mkdir -p "$OUT/tables"
chmod 700 "$OUT"

echo "Backing up '$PG_DB' from container '$CONTAINER'"
echo "Destination: $OUT"
echo ""

psql_value() {
  docker exec "$CONTAINER" psql -X -q -A -t -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$PG_DB" -c "$1"
}

# 1. Exact snapshot. Binary custom format; restore with pg_restore, not CloudBeaver.
echo "[1/4] pg_dump -Fc  -> induction.dump"
docker exec "$CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" -Fc --no-owner --no-privileges \
  > "$OUT/induction.dump"
[ -s "$OUT/induction.dump" ] || die "induction.dump is empty — do not treat this run as a backup"

# 2. Data-only INSERTs. Prisma owns the schema, so the schema is not dumped here and
#    _prisma_migrations is excluded to keep Prisma's migration history authoritative.
echo "[2/4] pg_dump --data-only --column-inserts  -> induction_data_additive.sql"
docker exec "$CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" \
  --data-only --column-inserts --no-owner --no-privileges \
  --schema=public --exclude-table=public._prisma_migrations \
  > "$OUT/.raw-inserts.sql"

# Postgres 16 has no `pg_dump --on-conflict-do-nothing` (that landed in 17), so append the
# clause here. Statements are reassembled first because a text value may contain newlines;
# quote parity tells us where a statement really ends ('' inside a literal is two quotes,
# so parity stays correct).
AWK_PROG="$(mktemp)"
trap 'rm -f "$AWK_PROG" "$OUT/.raw-inserts.sql"' EXIT
cat > "$AWK_PROG" <<'AWK'
BEGIN { open_quote = 0; stmt = ""; quote = sprintf("%c", 39) }
{
  line = $0
  # Between statements, pass comments and blank lines straight through. Buffering them
  # would make the statement start with "--" so the INSERT test below would miss it.
  if (stmt == "" && (line ~ /^[ \t]*$/ || line ~ /^--/)) { print line; next }
  fields = split(line, parts, quote)
  quotes = (fields > 0) ? fields - 1 : 0   # split() returns 0 for an empty line
  stmt = (stmt == "") ? line : stmt "\n" line
  open_quote = (open_quote + quotes) % 2
  if (open_quote == 0 && line ~ /;[ \t]*$/) {
    if (stmt ~ /^INSERT INTO/) {
      sub(/;[ \t]*$/, " ON CONFLICT DO NOTHING;", stmt)
    }
    print stmt
    stmt = ""
  }
}
END { if (stmt != "") print stmt }
AWK

{
  echo "-- PGDM Induction — additive data restore"
  echo "-- Source database: $PG_DB   Taken: $STAMP"
  echo "--"
  echo "-- Additive only: every statement is INSERT ... ON CONFLICT DO NOTHING."
  echo "-- No DROP, no TRUNCATE, no DELETE. Rows that already exist are left untouched."
  echo "--"
  echo "-- Use this when the tables are empty or the ids still match. If the database was"
  echo "-- re-seeded, catalog rows (groups, specializations, admins) already exist under new"
  echo "-- ids, so those inserts are skipped and child rows can fail on foreign keys."
  echo "-- In that case use: npx tsx prisma/restore-from-backup.ts <backup-dir>"
  echo ""
  echo "SET session_replication_role = replica;"
  echo "BEGIN;"
  echo ""
  awk -f "$AWK_PROG" "$OUT/.raw-inserts.sql"
  echo ""
  echo "COMMIT;"
  echo "SET session_replication_role = DEFAULT;"
} > "$OUT/induction_data_additive.sql"

rm -f "$OUT/.raw-inserts.sql"

# 3. One JSON array per table for the Prisma restore script.
echo "[3/4] row_to_json per table -> tables/*.json"
mapfile -t TABLES < <(psql_value "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename")
[ "${#TABLES[@]}" -gt 0 ] || die "no tables found in schema public"

for table in "${TABLES[@]}"; do
  psql_value "SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json)::text FROM public.\"$table\" t" \
    > "$OUT/tables/$table.json"
done

# 4. Manifest.
echo "[4/4] MANIFEST.txt"
{
  echo "PGDM Induction — Postgres backup"
  echo "Taken:      $STAMP"
  echo "Host:       $(hostname)"
  echo "Container:  $CONTAINER"
  echo "Database:   $PG_DB"
  echo "User:       $PG_USER"
  echo "Tables:     ${#TABLES[@]} (excluding _prisma_migrations)"
  echo ""
  echo "Files"
  echo "  induction.dump               pg_restore -U $PG_USER -d $PG_DB --clean --if-exists (destructive; exact snapshot)"
  echo "  induction_data_additive.sql  additive INSERT ... ON CONFLICT DO NOTHING (CloudBeaver / psql)"
  echo "  tables/<table>.json          input for api/prisma/restore-from-backup.ts (additive, remaps ids)"
  echo ""
  echo "Row counts"
  for table in "${TABLES[@]}"; do
    printf '  %-40s %s\n' "$table" "$(psql_value "SELECT count(*) FROM public.\"$table\"")"
  done
} > "$OUT/MANIFEST.txt"

find "$OUT" -type f -exec chmod 600 {} +
chmod 700 "$OUT" "$OUT/tables"

echo ""
echo "Backup complete: $OUT"
du -sh "$OUT"
echo ""
echo "Verify before you change anything on the database:"
echo "  ls -lh $OUT"
echo "  head -n 20 $OUT/MANIFEST.txt"
