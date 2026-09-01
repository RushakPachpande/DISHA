/**
 * Wait until DISHA Postgres (localhost:5434) accepts connections.
 */
import net from 'node:net';

const host = process.env.DISHA_DB_HOST ?? '127.0.0.1';
const port = Number(process.env.DISHA_DB_PORT ?? 5435);
const timeoutMs = Number(process.env.DISHA_DB_WAIT_MS ?? 60_000);
const intervalMs = 1_000;

function tryConnect() {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    socket.setTimeout(2_000);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function main() {
  const started = Date.now();
  process.stdout.write(`Waiting for DISHA Postgres at ${host}:${port}`);

  while (Date.now() - started < timeoutMs) {
    if (await tryConnect()) {
      console.log(' — ready');
      return;
    }
    process.stdout.write('.');
    await new Promise((r) => setTimeout(r, intervalMs));
  }

  console.error('\nTimed out waiting for DISHA Postgres. Run: npm run db:disha:up');
  process.exit(1);
}

main();
