import { createApp } from './app.js';
import { env } from './config/env.js';
import { resolveAdminAppUrl, resolveStudentAppUrl } from './lib/app-url.js';
import { isGlobalCorsEnabled, staticCorsOrigins } from './lib/cors-origin.js';
import { startAttemptSweeper } from './lib/attempt-sweeper.js';
import { closePrisma } from './lib/prisma.js';
import { closeRedis } from './lib/redis.js';
import { getCloudBeaverUpgradeHandler } from './modules/cloudbeaver/proxy.js';
import { attachSocketServer, closeSocketServer } from './socket/index.js';

const app = await createApp();
const EXPORT_TIMEOUT_MS = 10 * 60 * 1000;
const SHUTDOWN_FORCE_MS = 5_000;

const server = app.listen(env.PORT, env.HOST, () => {
  console.log(`DISHA API listening on http://${env.HOST}:${env.PORT}`);
  console.log(`Media directory: ${env.MEDIA_DIR}`);
  console.log(`Student app URL: ${resolveStudentAppUrl()}`);
  console.log(`Admin app URL: ${resolveAdminAppUrl()}`);
  console.log(`CORS origins: ${staticCorsOrigins().join(', ')}`);
  if (isGlobalCorsEnabled()) {
    console.log('ALLOW_GLOBAL_CORS: enabled (any Origin)');
  }
  if (env.CORS_ALLOW_PRIVATE_NETWORK) {
    console.log('Private-network CORS: enabled for ports 5173 and 5174');
    console.log(
      'Mobile dev: open the student Network URL on your phone (same WiFi), not localhost',
    );
  }
  startAttemptSweeper();
});

await attachSocketServer(server);

const cloudBeaverUpgrade = getCloudBeaverUpgradeHandler();
if (cloudBeaverUpgrade) {
  server.on('upgrade', cloudBeaverUpgrade);
}

server.requestTimeout = EXPORT_TIMEOUT_MS;
server.headersTimeout = EXPORT_TIMEOUT_MS + 5_000;

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[api] ${signal} — shutting down…`);

  const force = setTimeout(() => {
    console.error('[api] shutdown timed out — forcing exit');
    process.exit(1);
  }, SHUTDOWN_FORCE_MS);
  force.unref();

  try {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[api] HTTP close: ${message}`);
  }

  try {
    await closeSocketServer();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[api] Socket.IO close: ${message}`);
  }

  try {
    await closeRedis();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[api] Redis close: ${message}`);
  }

  try {
    await closePrisma();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[api] Prisma disconnect: ${message}`);
  }

  clearTimeout(force);
  console.log('[api] shutdown complete');
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
