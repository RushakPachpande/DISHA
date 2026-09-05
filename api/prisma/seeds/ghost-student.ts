import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../src/lib/prisma.js';
import { normalizeEmail } from '../../src/lib/normalize.js';
import {
  GHOST_COLLEGE_NAME,
  GHOST_FIRST_NAME,
  GHOST_FULL_NAME,
  GHOST_LAST_NAME,
  GHOST_LOCAL_EMAIL,
  GHOST_LOCAL_PASSWORD,
  GHOST_PHONE,
  PRODUCTION_SPECIALIZATIONS,
} from './constants.js';
import { isDirectRun, runSeedCli } from './run-cli.js';

const emailSchema = z
  .string()
  .trim()
  .min(1, 'GHOST_STUDENT_EMAIL is required')
  .max(200)
  .email('GHOST_STUDENT_EMAIL must be a valid email')
  .transform((value) => normalizeEmail(value));

const passwordSchema = z.string().min(8, 'GHOST_STUDENT_PASSWORD must be at least 8 characters');

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function requiredEnv(name: 'GHOST_STUDENT_EMAIL' | 'GHOST_STUDENT_PASSWORD') {
  const value = process.env[name]?.trim();
  if (value) return value;
  if (isProduction()) {
    throw new Error(`${name} is required in production`);
  }
  return name === 'GHOST_STUDENT_EMAIL' ? GHOST_LOCAL_EMAIL : GHOST_LOCAL_PASSWORD;
}

function resolveGhostCredentials() {
  const email = emailSchema.parse(requiredEnv('GHOST_STUDENT_EMAIL'));
  const password = passwordSchema.parse(requiredEnv('GHOST_STUDENT_PASSWORD'));
  return { email, password };
}

async function ensureCollege() {
  const existing = await prisma.college.findFirst({
    where: { name: GHOST_COLLEGE_NAME, active: true },
    orderBy: { createdAt: 'asc' },
  });
  if (existing) return existing;
  return prisma.college.create({ data: { name: GHOST_COLLEGE_NAME, active: true } });
}

async function ensureCourse(collegeId: string) {
  const existing = await prisma.course.findFirst({
    where: { collegeId, code: 'PGDM', active: true },
    orderBy: { createdAt: 'asc' },
  });
  if (existing) return existing;
  return prisma.course.create({
    data: { collegeId, name: 'PGDM', code: 'PGDM', active: true },
  });
}

async function ensureSpecialization(courseId: string) {
  const name = PRODUCTION_SPECIALIZATIONS[0];
  const existing = await prisma.specialization.findFirst({
    where: { courseId, name },
  });
  if (existing) return existing;
  return prisma.specialization.create({ data: { name, active: true, courseId } });
}

async function resolveGroupId(courseId: string) {
  const named = await prisma.group.findFirst({
    where: { courseId, name: 'Phoenix' },
    orderBy: { code: 'asc' },
  });
  if (named) return named.id;
  const first = await prisma.group.findFirst({
    where: { active: true, courseId },
    orderBy: { code: 'asc' },
  });
  return first?.id ?? null;
}

async function findGhostRecord(email: string) {
  const [byFlag, byEmail] = await Promise.all([
    prisma.student.findFirst({ where: { isGhost: true }, orderBy: { createdAt: 'asc' } }),
    prisma.student.findUnique({ where: { email } }),
  ]);
  if (byEmail && !byEmail.isGhost) {
    throw new Error(`GHOST_STUDENT_EMAIL is already used by a real student (${email})`);
  }
  if (byFlag && byEmail && byFlag.id !== byEmail.id) {
    throw new Error(
      'GHOST_STUDENT_EMAIL belongs to a different ghost account; keep one ghost student',
    );
  }
  return byFlag ?? byEmail;
}

export async function seedGhostStudent() {
  const { email, password } = resolveGhostCredentials();
  const college = await ensureCollege();
  const course = await ensureCourse(college.id);
  const specialization = await ensureSpecialization(course.id);
  const groupId = await resolveGroupId(course.id);
  const existing = await findGhostRecord(email);
  const passwordHash = await bcrypt.hash(password, 10);

  const profile = {
    email,
    passwordHash,
    isGhost: true,
    isActive: true,
    firstName: GHOST_FIRST_NAME,
    lastName: GHOST_LAST_NAME,
    fullName: GHOST_FULL_NAME,
    phone: GHOST_PHONE,
    collegeId: college.id,
    courseId: course.id,
    specializationId: specialization.id,
    chairmanVideoViewed: true,
    chairmanVideoPlaybackEnded: true,
    emergencyContactName: 'Internal Team',
    emergencyContactPhone: '9888888888',
    emergencyContactRelationship: 'Team',
    ...(groupId
      ? {
          groupId,
          groupSelectionLocked: true,
          groupSelectedAt: existing?.groupSelectedAt ?? new Date(),
        }
      : {}),
  };

  if (existing) {
    await prisma.student.update({
      where: { id: existing.id },
      data: {
        ...profile,
        sessionVersion: { increment: 1 },
      },
    });
    console.log(`Ghost student updated: ${email}`);
    return;
  }

  await prisma.student.create({
    data: profile,
  });
  console.log(`Ghost student created: ${email}`);
}

if (isDirectRun(import.meta.url)) {
  await runSeedCli('ghost student', seedGhostStudent);
}
