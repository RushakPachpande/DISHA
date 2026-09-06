/**
 * Dev-only API supervisor: nodemon with interactive terminal commands.
 *
 * Commands (type + Enter):
 *   rs     — restart the API
 *   q      — quit (also accepts "quit")
 * Ctrl+C  — quit
 *
 * Does not change production `npm start` or application request handling.
 */
import { execSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const nodemon = require('nodemon');

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(apiRoot);

const FORCE_QUIT_MS = 5_000;
let quitting = false;
let forceQuitTimer = null;

function clearForceQuit() {
  if (forceQuitTimer) {
    clearTimeout(forceQuitTimer);
    forceQuitTimer = null;
  }
}

/** Best-effort kill of this process tree (Windows-safe fallback). */
function forceKillSelfTree() {
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /pid ${process.pid} /T /F`, { stdio: 'ignore' });
    } else {
      process.kill(process.pid, 'SIGKILL');
    }
  } catch {
    process.exit(1);
  }
}

function quit() {
  if (quitting) return;
  quitting = true;
  console.log('\n[dev] quitting…');
  try {
    nodemon.emit('quit');
  } catch (err) {
    console.warn('[dev] nodemon quit emit failed:', err instanceof Error ? err.message : err);
  }
  clearForceQuit();
  forceQuitTimer = setTimeout(() => {
    console.warn('[dev] quit timed out — force-stopping…');
    forceKillSelfTree();
  }, FORCE_QUIT_MS);
  forceQuitTimer.unref?.();
}

function restart() {
  if (quitting) return;
  console.log('[dev] restarting…');
  nodemon.emit('restart');
}

console.log('[dev] API controls: rs = restart | q = quit | Ctrl+C = quit');

// Match api/nodemon.json — stdin owned by this supervisor, not nodemon.
nodemon({
  watch: ['src', '.env', '.env.dev', '.env.prod'],
  ext: 'ts,json',
  ignore: ['node_modules', 'dist', 'media'],
  exec: 'tsx src/index.ts',
  delay: 500,
  signal: 'SIGTERM',
  stdin: false,
  env: {
    ...process.env,
    NODE_ENV: 'development',
  },
});

nodemon
  .on('start', () => {
    if (!quitting) console.log('[dev] API started (rs / q / Ctrl+C)');
  })
  .on('restart', (files) => {
    if (files?.length) {
      console.log(`[dev] restarted (${files.length} file change${files.length === 1 ? '' : 's'})`);
    }
  })
  .on('crash', () => {
    console.error('[dev] API crashed — type rs to retry, or q to quit');
  })
  .on('exit', () => {
    if (!quitting) return;
    clearForceQuit();
    process.exit(0);
  })
  .on('quit', () => {
    clearForceQuit();
    // Give Windows a beat to reap the child before we exit the supervisor.
    setTimeout(() => process.exit(0), 250).unref?.();
  });

// Accept commands from a real TTY or a piped stdin (CI / smoke tests).
if (process.stdin.readable) {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: Boolean(process.stdin.isTTY),
  });

  rl.on('line', (line) => {
    const cmd = line.trim().toLowerCase();
    if (cmd === 'rs') restart();
    else if (cmd === 'q' || cmd === 'quit') {
      rl.close();
      quit();
    } else if (cmd.length > 0) {
      console.log('[dev] unknown command — use: rs | q');
    }
  });

  rl.on('SIGINT', () => {
    rl.close();
    quit();
  });

  if (!process.stdin.isTTY) {
    console.warn('[dev] stdin is not a TTY — typed rs/q still work if piped; Ctrl+C also quits');
  }
} else {
  console.warn('[dev] no stdin — use Ctrl+C / SIGTERM to quit');
}

process.on('SIGINT', () => quit());
process.on('SIGTERM', () => quit());
process.on('SIGHUP', () => quit());
