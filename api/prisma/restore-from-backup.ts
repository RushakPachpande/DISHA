import '../src/config/load-env.js';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import type { Prisma } from '../src/generated/prisma/client.js';
import { prisma } from '../src/lib/prisma.js';

/**
 * Additive restore from a folder produced by deploy/scripts/backup-induction-postgres.sh.
 *
 * Never deletes or overwrites. A backup row is inserted only when no live row already
 * holds its id or one of its unique keys. Rows that exist only in the live database
 * (a fresh seed's groups, the ghost student, a new admin) are left alone.
 *
 * The wipe seed recreates groups and specializations with new uuids, so backup children
 * would point at ids that no longer exist. Catalog rows are therefore matched on their
 * natural key (group name/code, email, setting key) and every child id is rewritten to
 * the live id before insert.
 *
 * Usage:
 *   npx tsx prisma/restore-from-backup.ts --dry-run <backup-dir>
 *   npx tsx prisma/restore-from-backup.ts --emit-sql <backup-dir>
 *   npx tsx prisma/restore-from-backup.ts <backup-dir>
 */

type Row = Record<string, unknown>;
type Db = Prisma.TransactionClient;

interface TableSpec {
  /** Physical table name (Prisma @@map). */
  table: string;
  /** Column sets that identify the same real-world row across databases. */
  uniqueBy?: readonly (readonly string[])[];
  /** Columns holding another table's id, rewritten before insert. */
  refs?: Readonly<Record<string, string>>;
  /** Id-shaped columns without a foreign key; rewritten only when the id is known. */
  softRefs?: readonly string[];
  /** No single `id` column, so rows cannot be referenced by id. Requires `pk`. */
  noId?: boolean;
  /** Primary key columns, used to detect rows that are already present. */
  pk?: readonly string[];
}

/** Parents before children: every ref must point at a table listed earlier. */
const TABLE_SPECS: readonly TableSpec[] = [
  { table: 'system_settings', noId: true, pk: ['key'] },
  { table: 'specializations', uniqueBy: [['name']] },
  { table: 'colleges', uniqueBy: [['name']] },
  { table: 'groups', uniqueBy: [['name'], ['code']] },
  {
    table: 'admin_users',
    uniqueBy: [['email'], ['group_id']],
    refs: { group_id: 'groups' },
  },
  { table: 'chairman_videos', uniqueBy: [['first_name_key']] },
  {
    table: 'students',
    uniqueBy: [['email'], ['phone']],
    refs: { specialization_id: 'specializations', college_id: 'colleges', group_id: 'groups' },
  },
  {
    table: 'auth_sessions',
    uniqueBy: [['refresh_token_hash']],
    refs: { admin_user_id: 'admin_users', student_id: 'students' },
    softRefs: ['replaced_by_id'],
  },
  { table: 'attendance_sessions', uniqueBy: [['date', 'name'], ['qr_token_hash']] },
  {
    table: 'attendance_qr_tokens',
    uniqueBy: [['token_hash']],
    refs: { session_id: 'attendance_sessions', issued_by_admin_id: 'admin_users' },
  },
  {
    table: 'attendance_records',
    uniqueBy: [['student_id', 'session_id']],
    refs: { student_id: 'students', session_id: 'attendance_sessions' },
  },
  { table: 'quizzes' },
  { table: 'questions', refs: { quiz_id: 'quizzes' } },
  { table: 'question_options', refs: { question_id: 'questions' } },
  {
    table: 'quiz_attempts',
    refs: { student_id: 'students', quiz_id: 'quizzes' },
    softRefs: ['reattempt_of'],
  },
  {
    table: 'student_responses',
    uniqueBy: [['attempt_id', 'question_id']],
    refs: { attempt_id: 'quiz_attempts', question_id: 'questions' },
  },
  { table: 'reattempt_grants', refs: { student_id: 'students', quiz_id: 'quizzes' } },
  { table: 'activities' },
  {
    table: 'activity_groups',
    noId: true,
    pk: ['activity_id', 'group_id'],
    refs: { activity_id: 'activities', group_id: 'groups' },
  },
  {
    table: 'activity_evaluations',
    uniqueBy: [['activity_id', 'group_id']],
    refs: { activity_id: 'activities', group_id: 'groups', mentor_id: 'admin_users' },
    softRefs: ['unlocked_by'],
  },
  {
    table: 'activity_evaluation_individuals',
    uniqueBy: [['evaluation_id', 'student_id']],
    refs: { evaluation_id: 'activity_evaluations', student_id: 'students' },
  },
  {
    table: 'activity_evaluation_groups',
    uniqueBy: [['evaluation_id']],
    refs: { evaluation_id: 'activity_evaluations' },
  },
  { table: 'mentor_dashboard_fields' },
  {
    table: 'mentor_dashboard_submissions',
    uniqueBy: [['group_id', 'submission_date']],
    refs: { mentor_id: 'admin_users', group_id: 'groups' },
    softRefs: ['reopened_by'],
  },
  {
    table: 'mentor_dashboard_responses',
    uniqueBy: [['submission_id', 'field_id']],
    refs: { submission_id: 'mentor_dashboard_submissions', field_id: 'mentor_dashboard_fields' },
  },
  {
    table: 'individual_activity_scores',
    uniqueBy: [['activity_id', 'student_id']],
    refs: { activity_id: 'activities', student_id: 'students' },
  },
  {
    table: 'group_activity_scores',
    uniqueBy: [['activity_id', 'group_id']],
    refs: { activity_id: 'activities', group_id: 'groups' },
  },
  { table: 'reflections' },
  { table: 'reflection_questions', refs: { reflection_id: 'reflections' } },
  {
    table: 'reflection_submissions',
    uniqueBy: [['reflection_id', 'student_id']],
    refs: { reflection_id: 'reflections', student_id: 'students' },
  },
  {
    table: 'reflection_answers',
    uniqueBy: [['submission_id', 'question_id']],
    refs: { submission_id: 'reflection_submissions', question_id: 'reflection_questions' },
  },
  { table: 'audit_events', softRefs: ['actor_id', 'entity_id'] },
];

const INSERT_BATCH = 500;
const TRANSACTION_TIMEOUT_MS = 30 * 60 * 1000;
const USAGE = 'Usage: npx tsx prisma/restore-from-backup.ts [--dry-run|--emit-sql] <backup-dir>';

interface Options {
  dir: string;
  dryRun: boolean;
  emitSql: boolean;
}

interface IdMaps {
  /** table -> (backup id -> live id) */
  byTable: Map<string, Map<string, string>>;
  /** backup id -> live id, across every table, for softRefs */
  global: Map<string, string>;
}

interface TablePlan {
  table: string;
  columns: string[];
  rows: Row[];
  matched: number;
  conflicts: string[];
}

function parseArgs(argv: string[]): Options {
  const flags = argv.filter((arg) => arg.startsWith('--'));
  const positional = argv.filter((arg) => !arg.startsWith('--'));
  const unknown = flags.find((flag) => flag !== '--dry-run' && flag !== '--emit-sql');
  if (unknown) throw new Error(`Unknown option ${unknown}\n${USAGE}`);
  if (positional.length !== 1) throw new Error(USAGE);
  return {
    dir: resolve(positional[0]!),
    dryRun: flags.includes('--dry-run'),
    emitSql: flags.includes('--emit-sql'),
  };
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

function ident(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`Unsafe SQL identifier: ${name}`);
  return `"${name}"`;
}

function tablesDir(dir: string): string {
  const path = join(dir, 'tables');
  if (!existsSync(path)) {
    throw new Error(`No tables/ folder in ${dir} — pass a folder created by the backup script`);
  }
  return path;
}

function loadTableRows(dir: string, table: string): Row[] {
  const file = join(tablesDir(dir), `${table}.json`);
  if (!existsSync(file)) return [];
  const text = readFileSync(file, 'utf8').trim();
  if (!text) return [];
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error(`${file} does not contain a JSON array`);
  return parsed as Row[];
}

/** Tables in the backup that this script does not know about (schema drift). */
function unknownBackupTables(dir: string): string[] {
  const known = new Set(TABLE_SPECS.map((spec) => spec.table));
  return readdirSync(tablesDir(dir))
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.slice(0, -'.json'.length))
    .filter((table) => !known.has(table));
}

async function liveColumns(db: Db, table: string): Promise<string[]> {
  const rows = await db.$queryRawUnsafe<{ column_name: string }[]>(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`,
    table,
  );
  if (rows.length === 0)
    throw new Error(`Table public.${table} does not exist — run migrations first`);
  return rows.map((row) => row.column_name);
}

function pick(row: Row, columns: readonly string[]): Row {
  const out: Row = {};
  for (const column of columns) out[column] = row[column];
  return out;
}

/**
 * Look up live ids for many rows in one query. jsonb_populate_record types each probe
 * against the table itself, so dates, enums and uuids are compared as their real types.
 */
async function matchLiveIds(
  db: Db,
  table: string,
  keyColumns: readonly string[],
  probes: Row[],
  idColumn: string | null,
): Promise<Map<number, string | null>> {
  if (probes.length === 0) return new Map();
  const on = keyColumns
    .map((column) => `tgt.${ident(column)} = src.${ident(column)}`)
    .join(' AND ');
  const selected = idColumn ? `tgt.${ident(idColumn)}` : 'NULL::text';
  const sql = `
    SELECT src.__idx AS idx, ${selected} AS id
    FROM (
      SELECT (a.ord - 1)::int AS __idx, r.*
      FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS a(elem, ord)
      CROSS JOIN LATERAL jsonb_populate_record(NULL::public.${ident(table)}, a.elem) AS r
    ) src
    JOIN public.${ident(table)} tgt ON ${on}`;
  const rows = await db.$queryRawUnsafe<{ idx: number; id: string | null }[]>(
    sql,
    JSON.stringify(probes),
  );
  return new Map(rows.map((row) => [Number(row.idx), row.id]));
}

interface MatchResult {
  /** row index -> ids of live rows matched through a unique key */
  liveIds: Map<number, Set<string>>;
  /** row indexes that already exist in the live table */
  existing: Set<number>;
}

/** The primary key counts as a unique key, so rows already present are never re-inserted. */
function matchKeys(spec: TableSpec): readonly (readonly string[])[] {
  const pk = spec.pk ?? ['id'];
  return spec.noId ? [pk] : [pk, ...(spec.uniqueBy ?? [])];
}

async function findExisting(db: Db, spec: TableSpec, rows: Row[]): Promise<MatchResult> {
  const result: MatchResult = { liveIds: new Map(), existing: new Set() };
  for (const keyColumns of matchKeys(spec)) {
    const indexes: number[] = [];
    const probes: Row[] = [];
    rows.forEach((row, index) => {
      if (keyColumns.some((column) => row[column] === null || row[column] === undefined)) return;
      indexes.push(index);
      probes.push(pick(row, keyColumns));
    });
    const matches = await matchLiveIds(db, spec.table, keyColumns, probes, spec.noId ? null : 'id');
    for (const [probeIndex, liveId] of matches) {
      const rowIndex = indexes[probeIndex]!;
      result.existing.add(rowIndex);
      if (liveId === null) continue;
      const ids = result.liveIds.get(rowIndex) ?? new Set<string>();
      ids.add(liveId);
      result.liveIds.set(rowIndex, ids);
    }
  }
  return result;
}

function remapRow(row: Row, spec: TableSpec, maps: IdMaps): Row {
  const out: Row = { ...row };
  for (const [column, refTable] of Object.entries(spec.refs ?? {})) {
    const value = out[column];
    if (typeof value !== 'string') continue;
    const mapped = maps.byTable.get(refTable)?.get(value);
    if (mapped) out[column] = mapped;
  }
  for (const column of spec.softRefs ?? []) {
    const value = out[column];
    if (typeof value !== 'string') continue;
    const mapped = maps.global.get(value);
    if (mapped) out[column] = mapped;
  }
  return out;
}

function describeRow(row: Row, spec: TableSpec): string {
  const columns = (spec.uniqueBy ?? []).flat();
  const parts = columns.map((column) => `${column}=${String(row[column])}`);
  return parts.length > 0 ? parts.join(' ') : String(row.id);
}

function recordMapping(maps: IdMaps, table: string, backupId: string, liveId: string): void {
  const table_ = maps.byTable.get(table) ?? new Map<string, string>();
  table_.set(backupId, liveId);
  maps.byTable.set(table, table_);
  maps.global.set(backupId, liveId);
}

function classifyRows(
  spec: TableSpec,
  rows: Row[],
  found: MatchResult,
  maps: IdMaps,
  plan: TablePlan,
): void {
  rows.forEach((row, index) => {
    const backupId = typeof row.id === 'string' ? row.id : null;
    if (!backupId) {
      plan.conflicts.push(`row ${index} has no id`);
      return;
    }
    const liveIds = [...(found.liveIds.get(index) ?? [])];
    if (liveIds.length > 1) {
      plan.conflicts.push(
        `${describeRow(row, spec)} matches ${liveIds.length} different live rows`,
      );
      return;
    }
    recordMapping(maps, spec.table, backupId, liveIds[0] ?? backupId);
    if (found.existing.has(index)) plan.matched += 1;
    else plan.rows.push(row);
  });
}

async function buildTablePlan(
  db: Db,
  spec: TableSpec,
  backupRows: Row[],
  maps: IdMaps,
): Promise<TablePlan> {
  const rows = backupRows.map((row) => remapRow(row, spec, maps));
  const live = await liveColumns(db, spec.table);
  // Columns the backup does not have keep their database default, so a backup taken
  // before a migration still restores into the newer table.
  const columns = live.filter((column) => rows.some((row) => column in row));
  const plan: TablePlan = { table: spec.table, columns, rows: [], matched: 0, conflicts: [] };
  const found = await findExisting(db, spec, rows);
  if (spec.noId) {
    rows.forEach((row, index) => {
      if (found.existing.has(index)) plan.matched += 1;
      else plan.rows.push(row);
    });
    return plan;
  }
  classifyRows(spec, rows, found, maps, plan);
  return plan;
}

async function buildPlans(db: Db, dir: string): Promise<TablePlan[]> {
  const maps: IdMaps = { byTable: new Map(), global: new Map() };
  const plans: TablePlan[] = [];
  for (const spec of TABLE_SPECS) {
    const backupRows = loadTableRows(dir, spec.table);
    if (backupRows.length === 0) continue;
    plans.push(await buildTablePlan(db, spec, backupRows, maps));
  }
  return plans;
}

function insertSql(plan: TablePlan): string {
  const columns = plan.columns.map(ident).join(', ');
  return `INSERT INTO public.${ident(plan.table)} (${columns})
SELECT ${columns} FROM jsonb_populate_recordset(NULL::public.${ident(plan.table)}, $1::jsonb)
ON CONFLICT DO NOTHING`;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    out.push(items.slice(index, index + size));
  }
  return out;
}

async function applyPlans(db: Db, plans: TablePlan[]): Promise<number> {
  let inserted = 0;
  for (const plan of plans) {
    if (plan.rows.length === 0) continue;
    const sql = insertSql(plan);
    for (const batch of chunk(plan.rows, INSERT_BATCH)) {
      inserted += await db.$executeRawUnsafe(sql, JSON.stringify(batch));
    }
  }
  return inserted;
}

function emitSqlFile(dir: string, plans: TablePlan[]): string {
  const statements = plans
    .filter((plan) => plan.rows.length > 0)
    .map((plan) => {
      const columns = plan.columns.map(ident).join(', ');
      const json = JSON.stringify(plan.rows).replace(/'/g, "''");
      return `INSERT INTO public.${ident(plan.table)} (${columns})\nSELECT ${columns} FROM jsonb_populate_recordset(NULL::public.${ident(plan.table)}, '${json}'::jsonb)\nON CONFLICT DO NOTHING;`;
    });
  const header = [
    '-- PGDM Induction — remapped additive restore',
    '-- Generated by prisma/restore-from-backup.ts --emit-sql',
    '--',
    '-- Ids already point at the live rows that existed when this file was generated.',
    '-- Regenerate it if the database changes before you run it.',
    '-- Additive only: no DROP, no TRUNCATE, no DELETE.',
    '',
    'BEGIN;',
    '',
  ].join('\n');
  const file = join(dir, 'restore_remapped.sql');
  writeFileSync(file, `${header}${statements.join('\n\n')}\n\nCOMMIT;\n`, 'utf8');
  return file;
}

function printSummary(plans: TablePlan[]): void {
  console.log('');
  console.log(`  ${'table'.padEnd(38)} ${'insert'.padStart(7)} ${'present'.padStart(8)}`);
  for (const plan of plans) {
    const insert = String(plan.rows.length).padStart(7);
    const present = String(plan.matched).padStart(8);
    console.log(`  ${plan.table.padEnd(38)} ${insert} ${present}`);
  }
  const total = plans.reduce((sum, plan) => sum + plan.rows.length, 0);
  console.log('');
  console.log(`  Rows to insert: ${total}`);
  const conflicts = plans.flatMap((plan) => plan.conflicts.map((text) => `${plan.table}: ${text}`));
  if (conflicts.length === 0) return;
  console.log('');
  console.log(`  Skipped, ambiguous (${conflicts.length}):`);
  for (const conflict of conflicts.slice(0, 20)) console.log(`    ${conflict}`);
  if (conflicts.length > 20) console.log(`    … ${conflicts.length - 20} more`);
}

function warnUnknownTables(dir: string): void {
  const unknown = unknownBackupTables(dir);
  if (unknown.length === 0) return;
  console.log('');
  console.log(`  Ignored tables not known to this script: ${unknown.join(', ')}`);
  console.log('  Update TABLE_SPECS if these hold data you need.');
}

async function confirmRestore(): Promise<void> {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error('Restore needs an interactive terminal. Re-run it from an SSH shell.');
  }
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  const answer = await new Promise<string>((res) => {
    rl.question('Type RESTORE to insert the missing rows: ', res);
  });
  rl.close();
  if (answer.trim() !== 'RESTORE') throw new Error('Restore cancelled');
}

async function preview(options: Options): Promise<void> {
  const plans = await buildPlans(prisma, options.dir);
  printSummary(plans);
  warnUnknownTables(options.dir);
  if (!options.emitSql) {
    console.log('');
    console.log('  Dry run: nothing was written.');
    return;
  }
  const file = emitSqlFile(options.dir, plans);
  console.log('');
  console.log(`  Wrote ${file}`);
  console.log('  Run it in CloudBeaver, or: npx prisma db execute --file <that file>');
}

async function restore(options: Options): Promise<void> {
  await confirmRestore();
  console.log('');
  console.log('Restoring…');
  const { plans, inserted } = await prisma.$transaction(
    async (tx) => {
      const built = await buildPlans(tx, options.dir);
      return { plans: built, inserted: await applyPlans(tx, built) };
    },
    { maxWait: 30_000, timeout: TRANSACTION_TIMEOUT_MS },
  );
  printSummary(plans);
  warnUnknownTables(options.dir);
  console.log('');
  console.log(`Restore complete. Rows inserted: ${inserted}.`);
  console.log('Existing rows were left untouched; nothing was deleted.');
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (!existsSync(options.dir)) throw new Error(`Backup folder not found: ${options.dir}`);
  console.log('');
  console.log('PGDM Induction — additive restore from backup');
  console.log(`Backup: ${options.dir}`);
  console.log('Inserts missing rows only. Never deletes or overwrites existing rows.');
  if (options.dryRun || options.emitSql) {
    await preview(options);
    return;
  }
  await restore(options);
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
