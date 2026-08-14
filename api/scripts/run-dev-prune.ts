import 'dotenv/config';
import { prisma } from '../src/lib/prisma.js';
import { formatPruneCliError, runPrune, type PruneTarget } from '../src/lib/dev-prune.js';

export async function runPruneCli(target: PruneTarget) {
  try {
    const result = await runPrune(target);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(formatPruneCliError(err));
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
