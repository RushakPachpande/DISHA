/**
 * Additive DISHA catalog seed — never wipes.
 * Leaves imported PGDM students and program data untouched.
 * Layers IBMR/IPS courses, groups, induction windows, campus presets, and admins.
 *
 * Usage: npm run prisma:seed:catalog  (from api/)
 * Production NODE_ENV requires DISHA_IMPORT_OK=1.
 */
import '../src/config/load-env.js';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma.js';
import { seedDefaultSettings, upsertInductionWindow, upsertSettings } from '../src/lib/settings.js';

const INDUCTION_START = '2026-09-07';
const INDUCTION_END = '2026-09-19';
const DEFAULT_GROUP_CAPACITY = 8;
const GEOFENCE_RADIUS_METERS = 150;

const CAMPUS = {
  IBMR: { latitude: 18.642374542074155, longitude: 73.8007032004208 },
  IPS: { latitude: 18.632146633046688, longitude: 73.79965823842417 },
} as const;

const CATALOG = [
  {
    collegeName: 'IBMR',
    campus: CAMPUS.IBMR,
    courses: [
      { code: 'MCA', name: 'MCA' },
      { code: 'MBA_REGULAR', name: 'MBA REGULAR' },
      { code: 'MBA_PREMIUM', name: 'MBA PREMIUM' },
    ],
  },
  {
    collegeName: 'IPS',
    campus: CAMPUS.IPS,
    courses: [
      { code: 'MBA_REGULAR', name: 'MBA REGULAR' },
      { code: 'MBA_PREMIUM', name: 'MBA PREMIUM' },
    ],
  },
] as const;

/** Bootstrap-only when missing (empty DB). Never overwrite legacy role/password. */
const BOOTSTRAP_ADMINS = [
  {
    email: 'chairman@asmedu.org',
    password: 'Chairman@1234',
    role: 'chairman' as const,
    defaultName: 'Chairman',
  },
  {
    email: 'webadmin@nextgeninnov8.com',
    password: 'SuperAdmin@1234',
    role: 'admin' as const,
    defaultName: 'Web Admin',
  },
] as const;

const SUPERADMIN = {
  email: 'superadmin@disha.internal',
  password: 'SuperAdmin@123',
  role: 'super_admin' as const,
  defaultName: 'DISHA Super Admin',
} as const;

function assertDishaTarget() {
  const url = process.env.DATABASE_URL ?? '';
  const looksLikeDisha = url.includes(':5435') || url.includes('disha_induction');

  if (!looksLikeDisha) {
    throw new Error(
      'seed-disha.ts refuses to run: DATABASE_URL is not the DISHA database.\n' +
        'Point api/.env.dev at disha_induction on port 5435 (see api/.env.dev.example).',
    );
  }

  if (process.env.NODE_ENV === 'production' && process.env.DISHA_IMPORT_OK !== '1') {
    throw new Error(
      'seed-disha.ts refuses to run when NODE_ENV=production unless DISHA_IMPORT_OK=1.',
    );
  }
}

async function ensureCollege(name: string) {
  const existing = await prisma.college.findFirst({ where: { name } });
  if (!existing) {
    const created = await prisma.college.create({ data: { name, active: true } });
    console.log(`  college created: ${name}`);
    return { college: created, created: true };
  }
  if (!existing.active) {
    const updated = await prisma.college.update({
      where: { id: existing.id },
      data: { active: true },
    });
    console.log(`  college activated: ${name}`);
    return { college: updated, created: false };
  }
  console.log(`  college found: ${name}`);
  return { college: existing, created: false };
}

async function ensureCourse(collegeId: string, collegeName: string, code: string, name: string) {
  const existing = await prisma.course.findFirst({
    where: { collegeId, code },
  });
  if (existing) {
    console.log(`  course found: ${collegeName}/${code}`);
    return { course: existing, created: false };
  }
  const created = await prisma.course.create({
    data: { collegeId, code, name, active: true },
  });
  console.log(`  course created: ${collegeName}/${code}`);
  return { course: created, created: true };
}

async function ensureGroups(courseId: string, label: string) {
  let added = 0;
  for (let i = 1; i <= 10; i += 1) {
    const code = `G${String(i).padStart(2, '0')}`;
    const name = `Group ${i}`;
    const existing = await prisma.group.findFirst({
      where: { courseId, OR: [{ code }, { name }] },
    });
    if (existing) continue;
    await prisma.group.create({
      data: { courseId, code, name, capacity: DEFAULT_GROUP_CAPACITY, active: true },
    });
    added += 1;
  }
  console.log(`  groups on ${label}: +${added} (target 10)`);
  return added;
}

async function configureCourseSettings(
  courseId: string,
  campus: { latitude: number; longitude: number },
) {
  await seedDefaultSettings(courseId);
  await upsertInductionWindow(courseId, INDUCTION_START, INDUCTION_END);
  await upsertSettings(courseId, {
    campusLatitude: campus.latitude,
    campusLongitude: campus.longitude,
    geofenceRadiusMeters: GEOFENCE_RADIUS_METERS,
  });
}

async function ensureCampusPresets() {
  const presets = [
    { name: 'IBMR', ...CAMPUS.IBMR, sortOrder: 0 },
    { name: 'IPS', ...CAMPUS.IPS, sortOrder: 1 },
  ];

  for (const preset of presets) {
    await prisma.campusLocationPreset.upsert({
      where: { name: preset.name },
      create: {
        name: preset.name,
        latitude: preset.latitude,
        longitude: preset.longitude,
        sortOrder: preset.sortOrder,
      },
      update: {
        latitude: preset.latitude,
        longitude: preset.longitude,
        sortOrder: preset.sortOrder,
      },
    });
    console.log(`  campus preset upserted: ${preset.name}`);
  }
}

async function ensureAdmins() {
  for (const admin of BOOTSTRAP_ADMINS) {
    if (admin.role === 'chairman') {
      const existing = await prisma.chairmanUser.findUnique({ where: { email: admin.email } });
      if (existing) {
        if (!existing.isActive) {
          await prisma.chairmanUser.update({
            where: { id: existing.id },
            data: { isActive: true },
          });
          console.log(`  chairman activated (password kept): ${admin.email}`);
        } else {
          console.log(`  chairman found (password kept): ${admin.email}`);
        }
        continue;
      }
      const passwordHash = await bcrypt.hash(admin.password, 10);
      await prisma.chairmanUser.create({
        data: {
          email: admin.email,
          passwordHash,
          name: admin.defaultName,
          isActive: true,
        },
      });
      console.log(`  chairman created: ${admin.email}`);
      continue;
    }

    const existing = await prisma.adminUser.findUnique({ where: { email: admin.email } });
    if (existing) {
      // Keep legacy password hash and role — only ensure active.
      if (!existing.isActive) {
        await prisma.adminUser.update({
          where: { id: existing.id },
          data: { isActive: true },
        });
        console.log(`  admin activated (role/password kept): ${admin.email}`);
      } else {
        console.log(`  admin found (role/password kept): ${admin.email}`);
      }
      continue;
    }
    const passwordHash = await bcrypt.hash(admin.password, 10);
    await prisma.adminUser.create({
      data: {
        email: admin.email,
        passwordHash,
        name: admin.defaultName,
        role: admin.role,
        isActive: true,
      },
    });
    console.log(`  admin created: ${admin.email} (${admin.role})`);
  }

  const existingSuper = await prisma.adminUser.findUnique({
    where: { email: SUPERADMIN.email },
  });
  if (!existingSuper) {
    const passwordHash = await bcrypt.hash(SUPERADMIN.password, 10);
    await prisma.adminUser.create({
      data: {
        email: SUPERADMIN.email,
        passwordHash,
        name: SUPERADMIN.defaultName,
        role: SUPERADMIN.role,
        isActive: true,
      },
    });
    console.log(`  admin created: ${SUPERADMIN.email} (${SUPERADMIN.role})`);
  } else {
    await prisma.adminUser.update({
      where: { id: existingSuper.id },
      data: {
        role: SUPERADMIN.role,
        isActive: true,
        passwordHash: await bcrypt.hash(SUPERADMIN.password, 10),
        name: existingSuper.name || SUPERADMIN.defaultName,
      },
    });
    console.log(`  admin upserted: ${SUPERADMIN.email} (${SUPERADMIN.role})`);
  }
}

async function pgdmStudentCount() {
  return prisma.student.count({
    where: { course: { code: 'PGDM' } },
  });
}

async function main() {
  assertDishaTarget();

  console.log('=== Additive DISHA catalog seed ===\n');

  const pgdmBefore = await pgdmStudentCount();
  console.log(`PGDM students before: ${pgdmBefore}\n`);

  console.log('Colleges & courses');
  let coursesCreated = 0;
  let groupsAdded = 0;

  for (const collegeDef of CATALOG) {
    const { college } = await ensureCollege(collegeDef.collegeName);

    for (const courseDef of collegeDef.courses) {
      const { course, created } = await ensureCourse(
        college.id,
        collegeDef.collegeName,
        courseDef.code,
        courseDef.name,
      );
      if (created) coursesCreated += 1;

      await configureCourseSettings(course.id, collegeDef.campus);
      console.log(
        `  settings: ${collegeDef.collegeName}/${courseDef.code} induction ${INDUCTION_START}→${INDUCTION_END}, r=${GEOFENCE_RADIUS_METERS}m`,
      );

      groupsAdded += await ensureGroups(course.id, `${collegeDef.collegeName}/${courseDef.code}`);
    }
  }

  console.log('\nCampus presets');
  await ensureCampusPresets();

  console.log('\nAdmins');
  await ensureAdmins();

  const pgdmAfter = await pgdmStudentCount();
  console.log(`\nPGDM students after: ${pgdmAfter}`);
  if (pgdmAfter !== pgdmBefore) {
    throw new Error(
      `PGDM student count changed (${pgdmBefore} → ${pgdmAfter}). Aborting — seed must not alter PGDM data.`,
    );
  }

  const courseRows = await prisma.course.findMany({
    include: { college: true },
    orderBy: [{ college: { name: 'asc' } }, { code: 'asc' }],
  });

  console.log('\n=== Summary ===');
  console.log(`Courses created this run: ${coursesCreated}`);
  console.log(`Groups added this run: ${groupsAdded}`);
  console.log('Catalog:');
  for (const row of courseRows) {
    console.log(`  ${row.college.name} / ${row.code} (${row.name})`);
  }
  console.log('\nAdditive DISHA seed complete.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
