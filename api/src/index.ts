import { createApp } from './app.js';
import { env } from './config/env.js';
import { startAttemptSweeper } from './lib/attempt-sweeper.js';

const app = createApp();
const EXPORT_TIMEOUT_MS = 10 * 60 * 1000;

const server = app.listen(env.PORT, env.HOST, () => {
  console.log(`Induction API listening on http://${env.HOST}:${env.PORT}`);
  startAttemptSweeper();
});

server.requestTimeout = EXPORT_TIMEOUT_MS;
server.headersTimeout = EXPORT_TIMEOUT_MS + 5_000;
