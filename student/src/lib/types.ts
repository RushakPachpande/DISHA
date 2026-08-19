export type StudentFeatures = {
  leaderboardEnabled: boolean;
  groupLeaderboardEnabled: boolean;
};

export const DEFAULT_STUDENT_FEATURES: StudentFeatures = {
  leaderboardEnabled: true,
  groupLeaderboardEnabled: true,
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
  phone: string;
  firstName: string | null;
  lastName: string | null;
  fullName: string | null;
  specializationId: string | null;
  specialization?: { id: string; name: string } | null;
  collegeId: string | null;
  college?: { id: string; name: string } | null;
  groupId: string | null;
  group?: { id: string; name: string; code: string } | null;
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
};
