/**
 * One-shot smoke: start API via dev-control on PORT (default 3011),
 * wait for /health, send `rs`, wait for restart, send `q`, confirm exit.
 * Does not touch port 3001.
 */
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.PORT || '3011';
const base = `http://127.0.0.1:${port}`;

async function waitHealth(ms = 90_000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return await res.json();
    } catch {
      // not up yet
    }
    await delay(500);
  }
  throw new Error(`health check timed out on ${base}`);
}

const child = spawn(process.execPath, ['scripts/dev-control.mjs'], {
  cwd: apiRoot,
  env: { ...process.env, PORT: port },
  stdio: ['pipe', 'pipe', 'pipe'],
});

let log = '';
child.stdout.on('data', (buf) => {
  const text = buf.toString();
  log += text;
  process.stdout.write(text);
});
child.stderr.on('data', (buf) => {
  const text = buf.toString();
  log += text;
  process.stderr.write(text);
});

const exitPromise = new Promise((resolve) => {
  child.on('exit', (code, signal) => resolve({ code, signal }));
});

try {
  console.log(`[smoke] waiting for health on ${base}…`);
  await waitHealth();
  console.log('[smoke] healthy — sending rs');
  child.stdin.write('rs\n');

  // Wait for shutdown+listen cycle: look for second "listening" or just re-health after brief down.
  await delay(2_000);
  await waitHealth();
  console.log('[smoke] healthy after rs — sending q');
  child.stdin.write('q\n');

  const { code, signal } = await Promise.race([
    exitPromise,
    delay(20_000).then(() => ({ code: null, signal: 'TIMEOUT' })),
  ]);

  if (signal === 'TIMEOUT') {
    child.kill('SIGTERM');
    throw new Error('quit timed out — child still running');
  }

  // Confirm port freed
  await delay(1_000);
  let stillUp = false;
  try {
    const res = await fetch(`${base}/health`);
    stillUp = res.ok;
  } catch {
    stillUp = false;
  }
  if (stillUp) throw new Error(`port ${port} still serving after quit`);

  console.log(`[smoke] OK — exited code=${code} signal=${signal ?? 'null'}`);
  process.exit(0);
} catch (err) {
  console.error('[smoke] FAILED:', err instanceof Error ? err.message : err);
  try {
    child.kill('SIGTERM');
  } catch {
    // ignore
  }
  process.exit(1);
}
