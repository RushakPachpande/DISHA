import { prisma } from '../../src/lib/prisma.js';
import { getSettings } from '../../src/lib/settings.js';
import { PRODUCTION_GROUPS } from './constants.js';
import { isDirectRun, runSeedCli } from './run-cli.js';

export async function seedProductionGroups() {
  const settings = await getSettings();
  const capacity = settings.defaultGroupCapacity;
  let created = 0;
  for (const group of PRODUCTION_GROUPS) {
    const byName = await prisma.group.findUnique({ where: { name: group.name } });
    if (byName) continue;
    const codeTaken = await prisma.group.findUnique({ where: { code: group.code } });
    const fallbackTaken = await prisma.group.findUnique({ where: { code: group.fallbackCode } });
    const code = !codeTaken ? group.code : !fallbackTaken ? group.fallbackCode : null;
    if (!code) {
      throw new Error(
        `Cannot create ${group.name}: codes ${group.code} and ${group.fallbackCode} are both taken`,
      );
    }
    await prisma.group.create({ data: { name: group.name, code, capacity, active: true } });
    created += 1;
  }
  console.log(`Groups: ${created} created, ${PRODUCTION_GROUPS.length - created} already present`);
}

if (isDirectRun(import.meta.url)) {
  await runSeedCli('groups', seedProductionGroups);
}
