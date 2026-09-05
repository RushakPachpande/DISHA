/**
 * Restore a legacy/prod pg_dump into local induction-postgres (5433), copy data into
 * DISHA (5435), force ASM→PGDM backfill, reset student passwords to Test@1234, promote
 * webadmin to super_admin (password kept), then optionally run additive catalog seed.
 *
 * Usage (repo root):
 *   npm run db:import-prod -- --sql=.\legacy-db.sql
 *   npm run db:import-prod -- --sql=D:\dumps\induction.sql --dry-run
 *   npm run db:import-prod -- --skip-restore
 *   npm run db:import-prod -- --sql=.\legacy-db.sql --skip-catalog
 *
 * Wipes local 5433 induction DB (unless --skip-restore) and all DISHA data tables.
 * Never touches production / remote hosts.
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
const skipRestore = args.includes('--skip-restore');
const skipCatalog = args.includes('--skip-catalog');

function parseSqlPath() {
  const flag = args.find((a) => a.startsWith('--sql='));
  if (!flag) return null;
  return flag.slice('--sql='.length).trim().replace(/^["']|["']$/g, '');
}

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

function preflight(sqlPath) {
  log('preflight', 'Checking Docker containers…');

  if (!dockerRunning(LEGACY_CONTAINER)) {
    fail(
      `Legacy container "${LEGACY_CONTAINER}" is not running. Start local legacy stack (port 5433).`,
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

  let resolved = null;
  if (!skipRestore) {
    if (!sqlPath) {
      fail('Missing --sql=<path> to a legacy/prod .sql dump file.');
    }
    resolved = path.isAbsolute(sqlPath) ? sqlPath : path.resolve(repoRoot, sqlPath);
    if (!fs.existsSync(resolved)) {
      fail(`SQL file not found: ${resolved}`);
    }
    const size = fs.statSync(resolved).size;
    if (size <= 0) {
      fail(`SQL file is empty: ${resolved}`);
    }
    log('preflight', `SQL dump: ${resolved} (${(size / 1024 / 1024).toFixed(2)} MiB)`);
  } else {
    log('preflight', 'Skip restore — using current data in induction-postgres');
  }

  assertLocalDevOnly();
  log('preflight', 'Containers OK');
  return resolved;
}

function restoreLegacy(sqlAbsPath) {
  if (skipRestore) {
    log('restore', 'Skipped (--skip-restore)');
    return;
  }

  log('restore', 'Recreating local induction database on 5433…');
  if (dryRun) {
    log('dry-run', 'restore: DROP/CREATE induction + stream SQL');
    return;
  }

  run(
    `docker exec ${LEGACY_CONTAINER} psql -U ${LEGACY_USER} -d postgres -v ON_ERROR_STOP=1 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${LEGACY_DB}' AND pid <> pg_backend_pid();"`,
    { label: 'terminate legacy connections' },
  );
  run(
    `docker exec ${LEGACY_CONTAINER} psql -U ${LEGACY_USER} -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS ${LEGACY_DB};"`,
    { label: 'drop induction' },
  );
  run(
    `docker exec ${LEGACY_CONTAINER} psql -U ${LEGACY_USER} -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${LEGACY_DB} OWNER ${LEGACY_USER};"`,
    { label: 'create induction' },
  );

  // Windows-friendly: cmd.exe redirection into docker exec -i (CLONE_PROD_TO_DEV pattern)
  const restoreCmd =
    process.platform === 'win32'
      ? `cmd.exe /c "docker exec -i ${LEGACY_CONTAINER} psql -U ${LEGACY_USER} -d ${LEGACY_DB} -v ON_ERROR_STOP=1 < "${sqlAbsPath}""`
      : `cat "${sqlAbsPath}" | docker exec -i ${LEGACY_CONTAINER} psql -U ${LEGACY_USER} -d ${LEGACY_DB} -v ON_ERROR_STOP=1`;

  log('restore', 'Streaming dump into induction-postgres (this can take a while)…');
  run(restoreCmd, { label: 'psql restore' });

  const students = psqlCount(LEGACY_CONTAINER, LEGACY_USER, LEGACY_DB, 'students');
  if (students === 0) {
    log('restore', 'Warning: 0 students after restore — check the dump.');
  } else if (students !== null) {
    log('restore', `Legacy staging now has ${students} students`);
  }
}

function migrateDisha() {
  log('migrate', 'Ensuring DISHA schema is up to date…');
  run('npm run db:migrate', { label: 'db:migrate' });
}

function wipeDishaData() {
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
    run(`docker exec ${LEGACY_CONTAINER} rm -f ${legacyDumpPath}`, { label: 'cleanup legacy' });
    run(`docker exec ${DISHA_CONTAINER} rm -f ${dishaDumpPath}`, { label: 'cleanup disha' });
  } finally {
    fs.rmSync(dumpPath, { force: true });
  }

  log('copy', 'Data copy complete');
}

function runBackfill() {
  log('backfill', 'Running multi-course backfill (force ASM → PGDM)…');
  run('npm run prisma:backfill-multi-course --prefix api', {
    label: 'backfill',
    env: { BACKFILL_FORCE_ASM_PGDM: '1' },
  });
}

function runPostTransforms() {
  log('transform', 'Student passwords → Test@1234; webadmin → super_admin…');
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
    `docker exec ${DISHA_CONTAINER} psql -U ${DISHA_USER} -d ${DISHA_DB} -c "SELECT c.name, count(s.id) AS students FROM colleges c LEFT JOIN students s ON s.college_id = c.id GROUP BY c.name ORDER BY c.name;"`,
    { encoding: 'utf8', shell: true },
  );
  if (byCollege.status === 0) {
    log('verify', 'Students by college:');
    console.log(byCollege.stdout.trim());
  }

  const webadmin = spawnSync(
    `docker exec ${DISHA_CONTAINER} psql -U ${DISHA_USER} -d ${DISHA_DB} -t -A -c "SELECT role FROM admin_users WHERE email = 'webadmin@nextgeninnov8.com';"`,
    { encoding: 'utf8', shell: true },
  );
  if (webadmin.status === 0) {
    const role = webadmin.stdout.trim();
    if (role && role !== 'super_admin') {
      fail(`webadmin role is "${role}", expected super_admin`);
    }
    if (role) log('verify', `webadmin role: ${role}`);
  }
}

function main() {
  console.log('=== Import prod dump → DISHA (ASM/PGDM + student password reset) ===\n');
  if (dryRun) console.log('(dry-run mode — no changes will be made)\n');

  const sqlAbs = preflight(parseSqlPath());
  restoreLegacy(sqlAbs);
  migrateDisha();
  wipeDishaData();
  copyData();
  runBackfill();
  runPostTransforms();
  runCatalog();
  verify();

  console.log('\n=== Import complete ===');
  console.log('Start API: cd api && npm run dev');
  console.log('Students: Test@1234');
  console.log('Admins / mentors / chairman: legacy passwords');
  console.log('webadmin@nextgeninnov8.com: legacy password + super_admin');
  console.log('Admin scope: ASM → PGDM');
}

main();
