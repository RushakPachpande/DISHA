import type { Student } from '../generated/prisma/client.js';
import { getSettings } from './settings.js';

export type OnboardingStep = 'profile' | 'chairman' | 'group' | 'dashboard';

export async function onboardingState(student: Student) {
  const settings = await getSettings();
  const profileComplete = Boolean(
    student.fullName && student.specializationId && student.collegeId && student.phone,
  );
  const chairmanNeeded = settings.chairmanVideoEnabled && profileComplete && !student.chairmanVideoViewed;
  const groupNeeded = !student.groupId || !student.groupSelectionLocked;

  let nextStep: OnboardingStep = 'dashboard';
  if (!profileComplete) nextStep = 'profile';
  else if (chairmanNeeded) nextStep = 'chairman';
  else if (groupNeeded) nextStep = 'group';

  return {
    profileComplete,
    chairmanVideoViewed: student.chairmanVideoViewed,
    chairmanVideoRequired: chairmanNeeded,
    groupSelected: Boolean(student.groupId && student.groupSelectionLocked),
    nextStep,
  };
}

export const studentPublicInclude = {
  specialization: true,
  college: true,
  group: {
    include: {
      mentor: { select: { name: true, email: true, role: true } },
    },
  },
} as const;

export function publicStudent(student: Student & {
  specialization?: { id: string; name: string } | null;
  college?: { id: string; name: string } | null;
  group?: {
    id: string;
    name: string;
    code: string;
    mentor?: { name: string; email: string; role: string } | null;
  } | null;
}) {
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
