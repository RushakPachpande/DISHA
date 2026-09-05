export type StudentFeatures = {
  leaderboardEnabled: boolean;
  individualLeaderboardEnabled: boolean;
  individualTodayEnabled: boolean;
  individualOverallEnabled: boolean;
  groupLeaderboardEnabled: boolean;
  groupTodayEnabled: boolean;
  groupOverallEnabled: boolean;
};

export const DEFAULT_STUDENT_FEATURES: StudentFeatures = {
  leaderboardEnabled: true,
  individualLeaderboardEnabled: true,
  individualTodayEnabled: true,
  individualOverallEnabled: true,
  groupLeaderboardEnabled: true,
  groupTodayEnabled: true,
  groupOverallEnabled: true,
};

export type Onboarding = {
  profileComplete: boolean;
  chairmanVideoViewed: boolean;
  chairmanVideoRequired: boolean;
  groupSelected: boolean;
  nextStep: 'profile' | 'chairman' | 'group' | 'dashboard';
};

export type StudentUser = {
  id: string;
  email: string;
  collegeEmail: string | null;
  phone: string;
  firstName: string | null;
  lastName: string | null;
  fullName: string | null;
  specializationId: string | null;
  specialization?: { id: string; name: string } | null;
  collegeId: string | null;
  college?: { id: string; name: string } | null;
  courseId: string | null;
  course?: { id: string; name: string; code: string } | null;
  groupId: string | null;
  group?: { id: string; name: string; code: string } | null;
  mentor: { name: string; email: string } | null;
  groupSelectionLocked: boolean;
  chairmanVideoViewed: boolean;
  chairmanVideoFilename: string | null;
  chairmanVideoUrl: string | null;
  medicalCondition: string | null;
  emergencyContact: {
    name: string | null;
    phone: string | null;
    relationship: string | null;
  };
  role: 'student';
  mustChangePassword: boolean;
};

export type MentorUser = {
  id: string;
  email: string;
  name: string;
  role: 'mentor';
  groupId: string | null;
  groupName: string | null;
  group: { id: string; name: string; code: string } | null;
  mustChangePassword: boolean;
};

export type PortalUser = StudentUser | MentorUser;

export function isStudentUser(user: PortalUser | null | undefined): user is StudentUser {
  return user?.role === 'student';
}

export function isMentorUser(user: PortalUser | null | undefined): user is MentorUser {
  return user?.role === 'mentor';
}
