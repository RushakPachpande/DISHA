import type { Student } from '../generated/prisma/client.js';
import { getSettings } from './settings.js';

export type OnboardingStep = 'profile' | 'chairman' | 'group' | 'dashboard';

export async function onboardingState(student: Student) {
  const settings = await getSettings();
  const profileComplete = Boolean(student.fullName && student.specializationId && student.phone);
  const chairmanNeeded =
    settings.chairmanVideoEnabled &&
    profileComplete &&
    !student.chairmanVideoViewed &&
    Boolean(student.chairmanVideoFilename || student.chairmanVideoUrl);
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

export function publicStudent(student: Student & { specialization?: { id: string; name: string } | null; group?: { id: string; name: string; code: string } | null }) {
  return {
    id: student.id,
    email: student.email,
    phone: student.phone,
    firstName: student.firstName,
    lastName: student.lastName,
    fullName: student.fullName,
    specializationId: student.specializationId,
    specialization: student.specialization ?? null,
    groupId: student.groupId,
    group: student.group ?? null,
    groupSelectionLocked: student.groupSelectionLocked,
    chairmanVideoViewed: student.chairmanVideoViewed,
    chairmanVideoFilename: student.chairmanVideoFilename,
    chairmanVideoUrl: student.chairmanVideoUrl,
    isActive: student.isActive,
    role: 'student' as const,
  };
}
