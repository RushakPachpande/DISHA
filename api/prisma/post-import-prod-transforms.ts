/**
 * Post-import transforms for a legacy → DISHA load.
 * - Reset every student password to Test@1234
 * - Upsert superadmin@disha.internal / SuperAdmin@123 (role super_admin)
 * - Do not change legacy admin/mentor/chairman passwords or roles
 *
 * Usage (from api/): npm run prisma:post-import-prod
 * Guards: DISHA DATABASE_URL only; NODE_ENV=production requires DISHA_IMPORT_OK=1.
 */
import '../src/config/load-env.js';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma.js';

const STUDENT_PASSWORD = 'Test@1234';
const SUPERADMIN_EMAIL = 'superadmin@disha.internal';
const SUPERADMIN_PASSWORD = 'SuperAdmin@123';
const SUPERADMIN_NAME = 'DISHA Super Admin';

function assertDishaTarget() {
  const url = process.env.DATABASE_URL ?? '';
  const ok = url.includes(':5435') || url.includes('disha_induction');
  if (!ok) {
    throw new Error(
      'post-import-prod-transforms refuses to run: DATABASE_URL is not DISHA.\n' +
        'Point api/.env at disha_induction on port 5435.',
    );
  }
  if (process.env.NODE_ENV === 'production' && process.env.DISHA_IMPORT_OK !== '1') {
    throw new Error(
      'post-import-prod-transforms refuses to run when NODE_ENV=production unless DISHA_IMPORT_OK=1.',
    );
  }
}

async function ensureSuperAdmin() {
  const passwordHash = await bcrypt.hash(SUPERADMIN_PASSWORD, 10);
  const existing = await prisma.adminUser.findUnique({
    where: { email: SUPERADMIN_EMAIL },
  });

  if (!existing) {
    await prisma.adminUser.create({
      data: {
        email: SUPERADMIN_EMAIL,
        passwordHash,
        name: SUPERADMIN_NAME,
        role: 'super_admin',
        isActive: true,
        mustChangePassword: false,
      },
    });
    console.log(`Created ${SUPERADMIN_EMAIL} (super_admin)`);
    return;
  }

  await prisma.adminUser.update({
    where: { id: existing.id },
    data: {
      passwordHash,
      role: 'super_admin',
      isActive: true,
      name: existing.name || SUPERADMIN_NAME,
      mustChangePassword: false,
    },
  });
  console.log(`Updated ${SUPERADMIN_EMAIL} (super_admin, password refreshed)`);
}

async function main() {
  assertDishaTarget();

  console.log('=== Post-import DISHA transforms ===\n');

  const passwordHash = await bcrypt.hash(STUDENT_PASSWORD, 10);
  const studentResult = await prisma.student.updateMany({
    data: { passwordHash },
  });
  console.log(`Students password reset to "${STUDENT_PASSWORD}": ${studentResult.count}`);
  console.log('Legacy admins / mentors / chairman: passwords and roles unchanged');

  await ensureSuperAdmin();

  const byCollege = await prisma.student.groupBy({
    by: ['collegeId'],
    _count: { id: true },
  });
  console.log('\nStudents by college:');
  for (const row of byCollege) {
    if (!row.collegeId) {
      console.log(`  (null): ${row._count.id}`);
      continue;
    }
    const college = await prisma.college.findUnique({ where: { id: row.collegeId } });
    console.log(`  ${college?.name ?? row.collegeId}: ${row._count.id}`);
  }

  console.log('\nDone.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
