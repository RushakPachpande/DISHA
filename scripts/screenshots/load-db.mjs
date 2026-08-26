#!/usr/bin/env node
/**
 * Load a SQL dump into the screenshots Postgres (host 5434).
 * Recreates the induction database inside that container only.
 *
 * Usage:
 *   node scripts/screenshots/load-db.mjs --sql C:\path\to\induction_dummy.sql
 */
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

const CONTAINER = 'induction-postgres-screenshots';
const COMPOSE_FILE = 'docker-compose.screenshots.yml';

const { values } = parseArgs({
  options: {
    sql: { type: 'string' },
  },
});

function die(message) {
  console.error(message);
  process.exit(1);
}

function run(command, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: opts.stdio ?? 'inherit',
      shell: opts.shell ?? false,
      cwd: opts.cwd,
      env: opts.env,
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(' ')} exited with ${code}`));
    });
  });
}

function runCapture(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => {
      out += d.toString();
    });
    child.stderr.on('data', (d) => {
      err += d.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(out.trim());
      else reject(new Error(err || `${command} exited ${code}`));
    });
  });
}

if (!values.sql) {
  die('Usage: node scripts/screenshots/load-db.mjs --sql <path-to-dump.sql>');
}

const sqlPath = path.resolve(values.sql);
await access(sqlPath).catch(() => die(`SQL file not found: ${sqlPath}`));

const root = path.resolve('.');

console.log('Ensuring screenshots Postgres is up...');
await run('docker', ['compose', '-f', COMPOSE_FILE, 'up', '-d'], { cwd: root });

console.log('Waiting for container healthy...');
for (let i = 0; i < 30; i += 1) {
  try {
    const status = await runCapture('docker', [
      'inspect',
      '-f',
      '{{.State.Health.Status}}',
      CONTAINER,
    ]);
    if (status === 'healthy') break;
  } catch {
    // not ready
  }
  if (i === 29) die(`Container ${CONTAINER} did not become healthy. Is Docker running?`);
  await new Promise((r) => setTimeout(r, 1000));
}

console.log('Recreating database induction inside screenshots container...');
await run('docker', [
  'exec',
  '-i',
  CONTAINER,
  'psql',
  '-U',
  'induction',
  '-d',
  'postgres',
  '-c',
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'induction' AND pid <> pg_backend_pid();",
]);
await run('docker', [
  'exec',
  '-i',
  CONTAINER,
  'psql',
  '-U',
  'induction',
  '-d',
  'postgres',
  '-c',
  'DROP DATABASE IF EXISTS induction;',
]);
await run('docker', [
  'exec',
  '-i',
  CONTAINER,
  'psql',
  '-U',
  'induction',
  '-d',
  'postgres',
  '-c',
  'CREATE DATABASE induction;',
]);

console.log(`Loading ${sqlPath} ...`);
// Pipe via Node stdin — avoids Windows cmd.exe breaking on paths with spaces
await new Promise((resolve, reject) => {
  const child = spawn(
    'docker',
    ['exec', '-i', CONTAINER, 'psql', '-U', 'induction', '-d', 'induction', '-v', 'ON_ERROR_STOP=1'],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const stream = createReadStream(sqlPath);
  stream.on('error', reject);
  child.on('error', reject);
  child.on('close', (code) => {
    if (code === 0) resolve();
    else reject(new Error(`docker exec psql exited with ${code}`));
  });
  stream.pipe(child.stdin);
});

console.log('Applying pending Prisma migrations on screenshots DB (5434)...');
const screenshotsDbUrl =
  process.env.SCREENSHOTS_DATABASE_URL ||
  'postgresql://induction:induction@127.0.0.1:5434/induction?schema=public';
await run('npx', ['prisma', 'migrate', 'deploy'], {
  cwd: path.resolve(root, 'api'),
  env: { ...process.env, DATABASE_URL: screenshotsDbUrl },
  shell: true,
});

console.log('\nScreenshots DB ready on 127.0.0.1:5434');
console.log('Next:');
console.log('  1. Stop your normal API if it is on port 3001');
console.log('  2. npm run api:screenshots');
console.log('  3. npm run screenshots -- --out <dir> --date-range YYYY-MM-DD,YYYY-MM-DD');
