/**
 * Copy all data read-only from legacy induction Postgres (5433) into DISHA (5435),
 * then remap every student to ASM → PGDM (IBMR/IIBR → ASM). Other rows keep the same IDs.
 *
 * Usage: node scripts/clone-legacy-to-disha.mjs [--dry-run] [--skip-wipe]
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const LEGACY_CONTAINER = 'induction-postgres';
const DISHA_CONTAINER = 'disha-induction-postgres';
const LEGACY_USER = 'induction';
const LEGACY_DB = 'induction';
const DISHA_USER = 'disha';
const DISHA_DB = 'disha_induction';

const BLOCKED_HOST_PATTERNS = [
  /amazonaws\.com/i,
  /azure/i,
  /digitalocean/i,
  /render\.com/i,
  /supabase/i,
  /neon\.tech/i,
  /railway\.app/i,
  /heroku/i,
  /\.prod\b/i,
  /production/i,
];

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const skipWipe = args.includes('--skip-wipe');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function log(step, message) {
  console.log(`[${step}] ${message}`);
}

function fail(message) {
  console.error(`\nError: ${message}`);
  process.exit(1);
}

function run(cmd, options = {}) {
  const { label = 'run', cwd = repoRoot, env, input } = options;
  if (dryRun) {
    log('dry-run', `${label}: ${cmd}`);
    return { status: 0, stdout: '' };
  }

  const result = spawnSync(cmd, {
    cwd,
    env: { ...process.env, ...env },
    input,
    encoding: 'utf8',
    shell: true,
    stdio: input ? ['pipe', 'pipe', 'pipe'] : ['inherit', 'pipe', 'pipe'],
  });

  if (result.status !== 0) {
    const stderr = result.stderr?.trim();
    fail(`${label} failed (exit ${result.status})${stderr ? `:\n${stderr}` : ''}`);
  }

  return result;
}

function dockerRunning(container) {
  const result = spawnSync(
    `docker inspect -f "{{.State.Running}}" ${container}`,
    { encoding: 'utf8', shell: true },
  );
  return result.status === 0 && result.stdout.trim() === 'true';
}

function dockerHealthy(container) {
  const result = spawnSync(
    `docker inspect -f "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}" ${container}`,
    { encoding: 'utf8', shell: true },
  );
  if (result.status !== 0) return false;
  const status = result.stdout.trim();
  return status === 'healthy' || status === 'none';
}

function psqlCount(container, user, db, table) {
  const sql = `SELECT COUNT(*) FROM ${table};`;
  const result = spawnSync(
    `docker exec ${container} psql -U ${user} -d ${db} -t -A -c "${sql}"`,
    { encoding: 'utf8', shell: true },
  );
  if (result.status !== 0) return null;
  const n = Number(result.stdout.trim());
  return Number.isFinite(n) ? n : null;
}

function assertLocalDevOnly() {
  for (const key of ['DATABASE_URL', 'LEGACY_DATABASE_URL']) {
    const value = process.env[key];
    if (!value) continue;
    for (const pattern of BLOCKED_HOST_PATTERNS) {
      if (pattern.test(value)) {
        fail(`${key} looks like a remote/production database. Refusing to run.`);
      }
    }
  }
}

function preflight() {
  log('preflight', 'Checking Docker containers…');

  if (!dockerRunning(LEGACY_CONTAINER)) {
    fail(`Legacy container "${LEGACY_CONTAINER}" is not running. Run: npm run db:up`);
  }
  if (!dockerHealthy(LEGACY_CONTAINER)) {
    fail(`Legacy container "${LEGACY_CONTAINER}" is not healthy yet. Wait and retry.`);
  }
  if (!dockerRunning(DISHA_CONTAINER)) {
    fail(`DISHA container "${DISHA_CONTAINER}" is not running. Run: npm run db:disha:up`);
  }
  if (!dockerHealthy(DISHA_CONTAINER)) {
    fail(`DISHA container "${DISHA_CONTAINER}" is not healthy yet. Wait and retry.`);
  }

  const legacyStudents = psqlCount(LEGACY_CONTAINER, LEGACY_USER, LEGACY_DB, 'students');
  if (legacyStudents === 0) {
    log('preflight', 'Warning: legacy database has 0 students — import will be empty.');
  } else if (legacyStudents !== null) {
    log('preflight', `Legacy database: ${legacyStudents} students`);
  }

  assertLocalDevOnly();
  log('preflight', 'Containers OK (legacy read-only, DISHA target only)');
}

function migrateDisha() {
  log('migrate', 'Ensuring DISHA schema is up to date…');
  run('npm run db:disha:migrate', { label: 'db:disha:migrate' });
}

function wipeDishaData() {
  if (skipWipe) {
    log('wipe', 'Skipped (--skip-wipe)');
    return;
  }

  log('wipe', 'Truncating DISHA data tables (keeping _prisma_migrations)…');

  const sql = `
DO $$
DECLARE
  tables text;
BEGIN
  SELECT string_agg(quote_ident(tablename), ', ')
    INTO tables
    FROM pg_tables
   WHERE schemaname = 'public'
     AND tablename <> '_prisma_migrations';

  IF tables IS NOT NULL THEN
    EXECUTE 'TRUNCATE TABLE ' || tables || ' RESTART IDENTITY CASCADE';
  END IF;
END $$;
`;

  run(
    `docker exec -i ${DISHA_CONTAINER} psql -U ${DISHA_USER} -d ${DISHA_DB} -v ON_ERROR_STOP=1`,
    { label: 'wipe', input: sql },
  );
}

function copyData() {
  log('copy', 'Dumping legacy data (read-only) and loading into DISHA…');

  const dumpPath = path.join(os.tmpdir(), `legacy-induction-${Date.now()}.sql`);
  const legacyDumpPath = '/tmp/legacy-induction-dump.sql';
  const dishaDumpPath = '/tmp/legacy-induction-dump.sql';

  const dumpCmd = [
    `docker exec ${LEGACY_CONTAINER}`,
    `pg_dump -U ${LEGACY_USER} -d ${LEGACY_DB}`,
    '--data-only --no-owner --no-acl',
    '--exclude-table=_prisma_migrations',
    `-f ${legacyDumpPath}`,
  ].join(' ');

  if (dryRun) {
    log('dry-run', `copy: ${dumpCmd}`);
    log('dry-run', `copy: docker cp ${LEGACY_CONTAINER}:${legacyDumpPath} → ${DISHA_CONTAINER}`);
    log('dry-run', `copy: docker exec ${DISHA_CONTAINER} psql -f ${dishaDumpPath}`);
    return;
  }

  try {
    run(dumpCmd, { label: 'pg_dump' });

    run(`docker cp ${LEGACY_CONTAINER}:${legacyDumpPath} "${dumpPath}"`, { label: 'docker cp (out)' });
    run(`docker cp "${dumpPath}" ${DISHA_CONTAINER}:${dishaDumpPath}`, { label: 'docker cp (in)' });

    run(
      `docker exec ${DISHA_CONTAINER} psql -U ${DISHA_USER} -d ${DISHA_DB} -v ON_ERROR_STOP=1 -f ${dishaDumpPath}`,
      { label: 'psql load' },
    );

    run(`docker exec ${LEGACY_CONTAINER} rm -f ${legacyDumpPath}`, { label: 'cleanup legacy' });
    run(`docker exec ${DISHA_CONTAINER} rm -f ${dishaDumpPath}`, { label: 'cleanup disha' });
  } finally {
    fs.rmSync(dumpPath, { force: true });
  }

  log('copy', 'Data copy complete');
}

function runBackfill() {
  log('backfill', 'Running multi-course backfill (force ASM → PGDM)…');
  run('npm run backfill:multi-course:disha --prefix api', {
    label: 'backfill',
    env: { BACKFILL_FORCE_ASM_PGDM: '1' },
  });
}

function verify() {
  log('verify', 'Row counts in DISHA after import:');

  const tables = [
    'colleges',
    'courses',
    'students',
    'groups',
    'quizzes',
    'activities',
    'attendance_records',
    'assessments',
  ];

  for (const table of tables) {
    const count = psqlCount(DISHA_CONTAINER, DISHA_USER, DISHA_DB, table);
    if (count !== null) {
      console.log(`  ${table}: ${count}`);
    }
  }

  const missingCourse = spawnSync(
    `docker exec ${DISHA_CONTAINER} psql -U ${DISHA_USER} -d ${DISHA_DB} -t -A -c "SELECT COUNT(*) FROM students WHERE course_id IS NULL;"`,
    { encoding: 'utf8', shell: true },
  );
  if (missingCourse.status === 0) {
    const n = Number(missingCourse.stdout.trim());
    if (n > 0) {
      fail(`${n} students still missing course_id after backfill.`);
    }
    log('verify', 'All students have course_id assigned');
  }

  const byCollege = spawnSync(
    `docker exec ${DISHA_CONTAINER} psql -U ${DISHA_USER} -d ${DISHA_DB} -c "SELECT c.name, count(s.id) AS students FROM colleges c LEFT JOIN students s ON s.college_id = c.id GROUP BY c.name ORDER BY c.name;"`,
    { encoding: 'utf8', shell: true },
  );
  if (byCollege.status === 0) {
    log('verify', 'Students by college:');
    console.log(byCollege.stdout.trim());
  }

  const notOnAsm = spawnSync(
    `docker exec ${DISHA_CONTAINER} psql -U ${DISHA_USER} -d ${DISHA_DB} -t -A -c "SELECT COUNT(*) FROM students s LEFT JOIN colleges c ON c.id = s.college_id WHERE c.name IS DISTINCT FROM 'ASM';"`,
    { encoding: 'utf8', shell: true },
  );
  if (notOnAsm.status === 0) {
    const n = Number(notOnAsm.stdout.trim());
    if (n > 0) {
      fail(`${n} students are not on college ASM after backfill.`);
    }
    log('verify', 'All students remapped to ASM');
  }
}

function main() {
  console.log('=== Clone legacy dev data → DISHA (ASM/PGDM remap) ===\n');
  if (dryRun) console.log('(dry-run mode — no changes will be made)\n');

  preflight();
  migrateDisha();
  wipeDishaData();
  copyData();
  runBackfill();
  verify();

  console.log('\n=== Import complete ===');
  console.log('Start API: cd api && npm run dev:disha');
  console.log('Log in with your legacy admin credentials from admin_users.');
  console.log('Admin scope: select ASM → PGDM.');
}

main();
