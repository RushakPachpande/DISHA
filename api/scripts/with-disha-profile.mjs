/**
 * Run a command with APP_PROFILE=disha (loads api/.env.disha via load-env).
 * Note: if api/.env.disha already exists, load-env prefers it for all local
 * commands without this wrapper; this script remains an explicit alias.
 * Usage: node scripts/with-disha-profile.mjs <command> [args...]
 */
import { spawnSync } from 'node:child_process';

process.env.APP_PROFILE = 'disha';

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('Usage: node scripts/with-disha-profile.mjs <command> [args...]');
  process.exit(1);
}

const result = spawnSync(args[0], args.slice(1), {
  stdio: 'inherit',
  shell: true,
  env: process.env,
});

process.exit(result.status ?? 1);
