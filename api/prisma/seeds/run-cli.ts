import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from '../../src/lib/prisma.js';

export function isDirectRun(metaUrl: string) {
  const self = path.resolve(fileURLToPath(metaUrl));
  const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
  return Boolean(entry) && self.toLowerCase() === entry.toLowerCase();
}

export async function runSeedCli(label: string, run: () => Promise<void>) {
  try {
    console.log(`Seeding ${label}…`);
    await run();
    console.log(`Done: ${label}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
