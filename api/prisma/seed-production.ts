import '../src/config/load-env.js';
import { seedProductionGroups } from './seeds/groups.js';
import { seedGhostStudent } from './seeds/ghost-student.js';
import { seedPracticeQuiz } from './seeds/practice-quiz.js';
import { seedProductionSettings } from './seeds/settings.js';
import { seedProductionSpecializations } from './seeds/specializations.js';
import { prisma } from '../src/lib/prisma.js';

async function main() {
  console.log('');
  console.log('PGDM Induction — additive production seed');
  console.log('This does not delete existing data.');
  console.log('');
  await seedProductionSettings();
  await seedProductionSpecializations();
  await seedProductionGroups();
  await seedPracticeQuiz();
  await seedGhostStudent();
  console.log('');
  console.log('Production seed complete.');
}

main()
  .catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
