import type { Student } from '../generated/prisma/client.js';
import { prisma } from './prisma.js';
import { getSettings } from './settings.js';
import { CHAIRMAN_MODULE_ENABLED } from './chairman-module.js';

export type OnboardingStep = 'profile' | 'chairman' | 'group' | 'dashboard';

async function healGroupSelectionLock(student: Student) {
  if (!student.groupId || student.groupSelectionLocked) return student;
  return prisma.student.update({
    where: { id: student.id },
    data: {
      groupSelectionLocked: true,
      groupSelectedAt: student.groupSelectedAt ?? new Date(),
    },
  });
}

export async function courseHasSpecializations(courseId: string | null | undefined) {
  if (!courseId) return false;
  const count = await prisma.specialization.count({
    where: { courseId, active: true },
  });
  return count > 0;
}

export async function isStudentProfileComplete(student: Student) {
  const specializationOk =
    Boolean(student.specializationId) || !(await courseHasSpecializations(student.courseId));
  return Boolean(
    student.fullName && student.collegeId && student.courseId && student.phone && specializationOk,
  );
}

export async function onboardingState(student: Student) {
  const current = await healGroupSelectionLock(student);
  const settings = student.courseId ? await getSettings(student.courseId) : null;
  const profileComplete = await isStudentProfileComplete(current);
  const chairmanNeeded =
    CHAIRMAN_MODULE_ENABLED &&
    Boolean(settings?.chairmanVideoEnabled) &&
    profileComplete &&
    !current.chairmanVideoViewed;
  const groupNeeded = !current.groupId;

  let nextStep: OnboardingStep = 'dashboard';
  if (!profileComplete) nextStep = 'profile';
  else if (chairmanNeeded) nextStep = 'chairman';
  else if (groupNeeded) nextStep = 'group';

  return {
    profileComplete,
    chairmanVideoViewed: current.chairmanVideoViewed,
    chairmanVideoRequired: chairmanNeeded,
    groupSelected: Boolean(current.groupId),
    nextStep,
  };
}

export const studentPublicInclude = {
  specialization: true,
  college: true,
  course: true,
  group: {
    include: {
      mentor: { select: { name: true, email: true, role: true } },
    },
  },
} as const;

export function publicStudent(
  student: Student & {
    specialization?: { id: string; name: string } | null;
    college?: { id: string; name: string } | null;
    course?: { id: string; name: string; code: string } | null;
    group?: {
      id: string;
      name: string;
      code: string;
      mentor?: { name: string; email: string; role: string } | null;
    } | null;
  },
) {
  const mentor =
    student.group?.mentor?.role === 'mentor'
      ? { name: student.group.mentor.name, email: student.group.mentor.email }
      : null;
  return {
    id: student.id,
    email: student.email,
    collegeEmail: student.collegeEmail,
    phone: student.phone,
    firstName: student.firstName,
    lastName: student.lastName,
    fullName: student.fullName,
    specializationId: student.specializationId,
    specialization: student.specialization ?? null,
    collegeId: student.collegeId,
    college: student.college ?? null,
    courseId: student.courseId,
    course: student.course ?? null,
    groupId: student.groupId,
    group: student.group
      ? { id: student.group.id, name: student.group.name, code: student.group.code }
      : null,
    mentor,
    groupSelectionLocked: student.groupSelectionLocked,
    chairmanVideoViewed: student.chairmanVideoViewed,
    chairmanVideoFilename: student.chairmanVideoFilename,
    chairmanVideoUrl: student.chairmanVideoUrl,
    medicalCondition: student.medicalCondition,
    emergencyContact: {
      name: student.emergencyContactName,
      phone: student.emergencyContactPhone,
      relationship: student.emergencyContactRelationship,
    },
    isActive: student.isActive,
    isGhost: student.isGhost,
    mustChangePassword: student.mustChangePassword,
    role: 'student' as const,
  };
}
