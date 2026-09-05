import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

export const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function resolveEnvPath(): string | undefined {
  const isProduction = process.env.NODE_ENV === 'production';

  // Prefer by NODE_ENV, but always fall through so Prisma CLI works when
  // migrate/generate run without NODE_ENV already set (common on VPS).
  // Chicken-and-egg: NODE_ENV often lives *inside* .env.prod, so we cannot
  // require it in the process env before choosing a file.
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
