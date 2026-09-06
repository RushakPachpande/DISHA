/**
 * Copy legacy induction data into DISHA (read-only on legacy).
 *
 * - Reads from induction-postgres via pg_dump --data-only (never writes to legacy)
 * - Writes only to disha-induction-postgres (wipe DISHA tables, load, backfill, auth, catalog)
 *
 * Usage (repo root):
 *   npm run db:import-prod
 *   npm run db:import-prod -- --dry-run
 *   npm run db:import-prod -- --skip-catalog
 *   npm run db:import-prod -- --force-asm
 *   npm run db:import-prod -- --reset-student-passwords   # local rehearsal only
 *
 * Default preserves all copied passwords; only upserts superadmin@disha.internal.
 * Do not use --force-asm or --reset-student-passwords on production cutover.
 *
 * Does not modify docker-compose. Does not DROP or restore the legacy database.
 * Loading a .sql dump into local induction-postgres (if needed) is manual operator work.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LEGACY_CONTAINER = 'induction-postgres';
const DISHA_CONTAINER = 'disha-induction-postgres';
const LEGACY_USER = 'induction';
const LEGACY_DB = 'induction';
const DISHA_USER = 'disha';
const DISHA_DB = 'disha_induction';
const SUPERADMIN_EMAIL = 'superadmin@disha.internal';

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
const skipCatalog = args.includes('--skip-catalog');
const forceAsm = args.includes('--force-asm');
const resetStudentPasswords =
  args.includes('--reset-student-passwords') || process.env.DISHA_RESET_STUDENT_PASSWORDS === '1';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function log(step, message) {
  console.log(`[${step}] ${message}`);
}

function fail(message) {
  console.error(`\nError: ${message}`);
  process.exit(1);
}

function warnRemovedFlags() {
  const hasSql = args.some((a) => a.startsWith('--sql='));
  const hasSkipRestore = args.includes('--skip-restore');
  if (hasSql || hasSkipRestore) {
    log(
      'note',
      '--sql= and --skip-restore were removed. This script never restores or drops legacy; ' +
        'it only reads induction-postgres and writes DISHA.',
    );
  }
}

function run(cmd, options = {}) {
  const { label = 'run', cwd = repoRoot, env, input } = options;
  if (dryRun) {
    log('dry-run', `${label}: ${typeof cmd === 'string' ? cmd : cmd.join(' ')}`);
    return { status: 0, stdout: '', stderr: '' };
  }

  const result = spawnSync(cmd, {
    cwd,
    env: { ...process.env, ...env },
    input,
    encoding: 'utf8',
    shell: true,
    stdio: input !== undefined ? ['pipe', 'pipe', 'pipe'] : ['inherit', 'pipe', 'pipe'],
  });

  if (result.status !== 0) {
    const stderr = (result.stderr || result.stdout || '').trim();
    fail(`${label} failed (exit ${result.status})${stderr ? `:\n${stderr}` : ''}`);
  }

  return result;
}

function dockerRunning(container) {
  const result = spawnSync(`docker inspect -f "{{.State.Running}}" ${container}`, {
    encoding: 'utf8',
    shell: true,
  });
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
  if (dryRun) return null;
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
    fail(
      `Legacy container "${LEGACY_CONTAINER}" is not running. Start legacy stack (read-only source).`,
    );
  }
  if (!dockerHealthy(LEGACY_CONTAINER)) {
    fail(`Legacy container "${LEGACY_CONTAINER}" is not healthy yet. Wait and retry.`);
  }
  if (!dockerRunning(DISHA_CONTAINER)) {
    fail(`DISHA container "${DISHA_CONTAINER}" is not running. Run: npm run db:up`);
  }
  if (!dockerHealthy(DISHA_CONTAINER)) {
    fail(`DISHA container "${DISHA_CONTAINER}" is not healthy yet. Wait and retry.`);
  }

  const students = psqlCount(LEGACY_CONTAINER, LEGACY_USER, LEGACY_DB, 'students');
  if (students === 0) {
    log('preflight', 'Warning: 0 students in legacy source — check induction-postgres data.');
  } else if (students !== null) {
    log('preflight', `Legacy source has ${students} students (read-only)`);
  }

  assertLocalDevOnly();
  log('preflight', 'Containers OK — legacy will not be written');
}

function migrateDisha() {
  log('migrate', 'Ensuring DISHA schema is up to date…');
  run('npm run db:migrate', { label: 'db:migrate' });
}

function wipeDishaData() {
  log('wipe', 'Truncating DISHA data tables only (keeping _prisma_migrations)…');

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
    { label: 'wipe-disha', input: sql },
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
    log('dry-run', 'copy: docker cp … → DISHA → psql');
    return;
  }

  try {
    run(dumpCmd, { label: 'pg_dump' });
    run(`docker cp ${LEGACY_CONTAINER}:${legacyDumpPath} "${dumpPath}"`, {
      label: 'docker cp (out)',
    });
    run(`docker cp "${dumpPath}" ${DISHA_CONTAINER}:${dishaDumpPath}`, {
      label: 'docker cp (in)',
    });
    run(
      `docker exec ${DISHA_CONTAINER} psql -U ${DISHA_USER} -d ${DISHA_DB} -v ON_ERROR_STOP=1 -f ${dishaDumpPath}`,
      { label: 'psql load' },
    );
    run(`docker exec ${LEGACY_CONTAINER} rm -f ${legacyDumpPath}`, { label: 'cleanup legacy tmp' });
    run(`docker exec ${DISHA_CONTAINER} rm -f ${dishaDumpPath}`, { label: 'cleanup disha tmp' });
  } finally {
    fs.rmSync(dumpPath, { force: true });
  }

  log('copy', 'Data copy complete (legacy untouched)');
}

function runBackfill() {
  if (forceAsm) {
    log('backfill', 'Running multi-course backfill (FORCE ASM → PGDM)…');
    run('npm run prisma:backfill-multi-course --prefix api', {
      label: 'backfill',
      env: { BACKFILL_FORCE_ASM_PGDM: '1' },
    });
    return;
  }

  log('backfill', 'Running multi-course backfill (clone PGDM per college)…');
  run('npm run prisma:backfill-multi-course --prefix api', {
    label: 'backfill',
    env: { BACKFILL_CLONE_PER_COLLEGE: '1' },
  });
}

function runPostTransforms() {
  if (resetStudentPasswords) {
    log(
      'transform',
      'Students → Test@1234 (local flag); ensure superadmin@disha.internal…',
    );
    run('npm run prisma:post-import-prod --prefix api -- --reset-student-passwords', {
      label: 'post-import-prod',
      env: { DISHA_RESET_STUDENT_PASSWORDS: '1' },
    });
    return;
  }

  log('transform', 'Preserve passwords; ensure superadmin@disha.internal…');
  run('npm run prisma:post-import-prod --prefix api', { label: 'post-import-prod' });
}

function runCatalog() {
  if (skipCatalog) {
    log('catalog', 'Skipped (--skip-catalog)');
    return;
  }
  log('catalog', 'Additive IBMR/IPS catalog seed…');
  run('npm run prisma:seed:catalog --prefix api', { label: 'seed:catalog' });
}

function verify() {
  if (dryRun) {
    log('verify', '(skipped in dry-run)');
    return;
  }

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

  const byCollege = spawnSync(
    `docker exec ${DISHA_CONTAINER} psql -U ${DISHA_USER} -d ${DISHA_DB} -c "SELECT col.name AS college, c.code AS course, count(s.id) AS students, (SELECT count(*) FROM quizzes q WHERE q.course_id = c.id) AS quizzes, (SELECT count(*) FROM attendance_sessions a WHERE a.course_id = c.id) AS sessions FROM courses c JOIN colleges col ON col.id = c.college_id LEFT JOIN students s ON s.course_id = c.id GROUP BY col.name, c.code, c.id ORDER BY col.name, c.code;"`,
    { encoding: 'utf8', shell: true },
  );
  if (byCollege.status === 0) {
    log('verify', 'Per college/course:');
    console.log(byCollege.stdout.trim());
  }

  const superadmin = spawnSync(
    `docker exec ${DISHA_CONTAINER} psql -U ${DISHA_USER} -d ${DISHA_DB} -t -A -c "SELECT role FROM admin_users WHERE email = '${SUPERADMIN_EMAIL}';"`,
    { encoding: 'utf8', shell: true },
  );
  if (superadmin.status === 0) {
    const role = superadmin.stdout.trim();
    if (!role) {
      fail(`${SUPERADMIN_EMAIL} not found after import`);
    }
    if (role !== 'super_admin') {
      fail(`${SUPERADMIN_EMAIL} role is "${role}", expected super_admin`);
    }
    log('verify', `${SUPERADMIN_EMAIL} role: ${role}`);
  }

  const legacyStudents = psqlCount(LEGACY_CONTAINER, LEGACY_USER, LEGACY_DB, 'students');
  if (legacyStudents !== null) {
    log('verify', `Legacy students still present (unchanged): ${legacyStudents}`);
  }
}

function main() {
  const mode = forceAsm ? 'ASM/PGDM force' : 'clone PGDM per college (IBMR/IIBR)';
  console.log(`=== Import legacy → DISHA (read-only legacy, ${mode}) ===\n`);
  if (dryRun) console.log('(dry-run mode — no changes will be made)\n');

  warnRemovedFlags();
  preflight();
  migrateDisha();
  wipeDishaData();
  copyData();
  runBackfill();
  runPostTransforms();
  runCatalog();
  verify();

  console.log('\n=== Import complete ===');
  console.log('Legacy induction-postgres: not modified');
  console.log('Start API: cd api && npm run dev');
  if (resetStudentPasswords) {
    console.log('Students: Test@1234 (--reset-student-passwords; not for production)');
  } else {
    console.log('Students: passwords preserved from legacy copy');
  }
  console.log('Admins / mentors / chairman: legacy passwords (roles unchanged)');
  console.log(`${SUPERADMIN_EMAIL}: SuperAdmin@123 (super_admin)`);
  if (forceAsm) {
    console.log('Admin scope: ASM → PGDM');
  } else {
    console.log('Admin scope: PGDM → IBMR and/or IIBR');
    console.log('Optional DEV: cd api && npm run prisma:seed:dummy');
  }
}

main();
