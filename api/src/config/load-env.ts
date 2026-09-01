import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

export const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function resolveEnvPath(): string | undefined {
  // DISHA local stack: APP_PROFILE=disha loads only api/.env.disha (port 5435 DB).
  if (process.env.APP_PROFILE === 'disha') {
    const dishaPath = resolve(apiRoot, '.env.disha');
    if (existsSync(dishaPath)) {
      return dishaPath;
    }
    console.warn(
      '[load-env] APP_PROFILE=disha but api/.env.disha is missing — copy from api/.env.disha.example',
    );
    return undefined;
  }

  // Prefer by NODE_ENV, but always fall through so Prisma CLI works when
  // migrate/generate run without NODE_ENV already set (common on VPS).
  // Chicken-and-egg: NODE_ENV often lives *inside* .env.prod, so we cannot
  // require it in the process env before choosing a file.
  const isProduction = process.env.NODE_ENV === 'production';
  const candidates = isProduction
    ? ['.env.prod', '.env', '.env.dev']
    : ['.env.dev', '.env', '.env.prod'];

  for (const name of candidates) {
    const fullPath = resolve(apiRoot, name);
    if (existsSync(fullPath)) {
      return fullPath;
    }
  }

  return undefined;
}

const envPath = resolveEnvPath();
if (envPath) {
  config({ path: envPath });
}
