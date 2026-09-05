/**
 * Post-import transforms for a legacy → DISHA load.
 * - Reset every student password to Test@1234
 * - Promote webadmin@nextgeninnov8.com to super_admin (password unchanged)
 *
 * Usage (from api/): npm run prisma:post-import-prod
 * Guards: refuses unless DATABASE_URL looks like local DISHA (5435 / disha_induction).
 */
import '../src/config/load-env.js';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma.js';

const STUDENT_PASSWORD = 'Test@1234';
const WEBADMIN_EMAIL = 'webadmin@nextgeninnov8.com';

function assertDishaTarget() {
  const url = process.env.DATABASE_URL ?? '';
  const ok = url.includes(':5435') || url.includes('disha_induction');
  if (!ok) {
    throw new Error(
      'post-import-prod-transforms refuses to run: DATABASE_URL is not local DISHA.\n' +
        'Point api/.env.dev at disha_induction on port 5435.',
    );
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('post-import-prod-transforms refuses to run when NODE_ENV=production.');
  }
}

async function main() {
  assertDishaTarget();

  console.log('=== Post-import prod transforms ===\n');

  const passwordHash = await bcrypt.hash(STUDENT_PASSWORD, 10);
  const studentResult = await prisma.student.updateMany({
    data: { passwordHash },
  });
  console.log(`Students password reset to "${STUDENT_PASSWORD}": ${studentResult.count}`);

  const webadmin = await prisma.adminUser.findUnique({
    where: { email: WEBADMIN_EMAIL },
  });
  if (!webadmin) {
    console.log(`Webadmin ${WEBADMIN_EMAIL}: not found (skipped role promote)`);
  } else {
    const before = webadmin.role;
    if (before === 'super_admin') {
      console.log(`Webadmin ${WEBADMIN_EMAIL}: already super_admin (password kept)`);
    } else {
      await prisma.adminUser.update({
        where: { id: webadmin.id },
        data: { role: 'super_admin', isActive: true },
      });
      console.log(
        `Webadmin ${WEBADMIN_EMAIL}: role ${before} → super_admin (password kept)`,
      );
    }
  }

  const asm = await prisma.college.findFirst({ where: { name: 'ASM' } });
  const pgdm = asm
    ? await prisma.course.findFirst({ where: { collegeId: asm.id, code: 'PGDM' } })
    : null;
  const onAsmPgdm = pgdm
    ? await prisma.student.count({ where: { collegeId: asm!.id, courseId: pgdm.id } })
    : 0;
  console.log(`\nStudents on ASM/PGDM: ${onAsmPgdm}`);
  console.log('Done.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
