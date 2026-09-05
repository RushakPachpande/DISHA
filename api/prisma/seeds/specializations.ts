import { prisma } from '../../src/lib/prisma.js';
import { PRODUCTION_SPECIALIZATIONS } from './constants.js';
import { isDirectRun, runSeedCli } from './run-cli.js';

export async function seedProductionSpecializations() {
  let created = 0;
  for (const name of PRODUCTION_SPECIALIZATIONS) {
    const existing = await prisma.specialization.findUnique({ where: { name } });
    if (existing) continue;
    await prisma.specialization.create({ data: { name, active: true } });
    created += 1;
  }
  console.log(
    `Specializations: ${created} created, ${PRODUCTION_SPECIALIZATIONS.length - created} already present`,
  );
}

if (isDirectRun(import.meta.url)) {
  await runSeedCli('specializations', seedProductionSpecializations);
}
