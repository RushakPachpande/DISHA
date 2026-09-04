/**
 * Additive DISHA catalog seed — never wipes.
 * Leaves ASM → PGDM students and all imported program data untouched.
 * Layers IBMR/IPS courses, groups, induction windows, campus presets, and admins.
 *
 * Usage: npm run seed:disha:fresh  (from repo root or api/)
 */
import '../src/config/load-env.js';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma.js';
import {
  seedDefaultSettings,
  upsertInductionWindow,
  upsertSettings,
} from '../src/lib/settings.js';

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

const ADMINS = [
  {
    email: 'chairman@asmedu.org',
    password: 'Chairman@1234',
    role: 'chairman' as const,
    defaultName: 'Chairman',
  },
  {
    email: 'webadmin@nextgeninnov8.com',
    password: 'SuperAdmin@1234',
    role: 'super_admin' as const,
    defaultName: 'Web Admin',
  },
] as const;

function assertDishaTarget() {
  const url = process.env.DATABASE_URL ?? '';
  const profile = process.env.APP_PROFILE ?? '';
  const looksLikeDisha =
    profile === 'disha' || url.includes(':5435') || url.includes('disha_induction');

  if (!looksLikeDisha) {
    throw new Error(
      'seed-disha.ts refuses to run: target is not DISHA.\n' +
        'Use `npm run seed:disha:fresh` (APP_PROFILE=disha) against disha_induction on port 5435.',
    );
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('seed-disha.ts refuses to run when NODE_ENV=production.');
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

async function ensureCourse(
  collegeId: string,
  collegeName: string,
  code: string,
  name: string,
) {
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
  for (const admin of ADMINS) {
    const passwordHash = await bcrypt.hash(admin.password, 10);
    const existing = await prisma.adminUser.findUnique({ where: { email: admin.email } });
    if (existing) {
      await prisma.adminUser.update({
        where: { id: existing.id },
        data: {
          passwordHash,
          role: admin.role,
          isActive: true,
        },
      });
      console.log(`  admin updated: ${admin.email} (${admin.role})`);
    } else {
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
  }
}

async function asmPgdmStudentCount() {
  const asm = await prisma.college.findFirst({ where: { name: 'ASM' } });
  if (!asm) return 0;
  return prisma.student.count({ where: { collegeId: asm.id } });
}

async function main() {
  assertDishaTarget();

  console.log('=== Additive DISHA catalog seed ===\n');

  const asmBefore = await asmPgdmStudentCount();
  console.log(`ASM students before: ${asmBefore}\n`);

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

  const asmAfter = await asmPgdmStudentCount();
  console.log(`\nASM students after: ${asmAfter}`);
  if (asmAfter !== asmBefore) {
    throw new Error(
      `ASM student count changed (${asmBefore} → ${asmAfter}). Aborting — seed must not alter ASM PGDM data.`,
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
