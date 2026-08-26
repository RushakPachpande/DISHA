#!/usr/bin/env node
/**
 * Start the API against the screenshots Postgres (5434) without changing api/.env.dev.
 * Stop your normal `npm run dev` API first so port 3001 is free.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(__dirname, '../../api');

const DATABASE_URL =
  process.env.SCREENSHOTS_DATABASE_URL ||
  'postgresql://induction:induction@127.0.0.1:5434/induction?schema=public';

console.log('Starting API with screenshots DATABASE_URL:');
console.log(`  ${DATABASE_URL.replace(/:[^:@/]+@/, ':***@')}`);
console.log('Main local DB on 5433 is untouched. Ctrl+C to stop.\n');

const child = spawn('npm', ['run', 'dev'], {
  cwd: apiDir,
  stdio: 'inherit',
  shell: true,
  env: {
    ...process.env,
    DATABASE_URL,
  },
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
