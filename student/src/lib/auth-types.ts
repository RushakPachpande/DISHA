import type { Onboarding, PortalUser, StudentFeatures, StudentUser } from './types';

export type AuthState = {
  token: string | null;
  user: PortalUser | null;
  onboarding: Onboarding | null;
  features: StudentFeatures;
  ready: boolean;
  login: (
    email: string,
    password: string,
  ) => Promise<{ user: PortalUser; onboarding: Onboarding | null }>;
  register: (payload: {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    confirmPassword: string;
    phone: string;
    specializationId?: string;
    collegeId: string;
    courseId: string;
    agreedToPolicy?: boolean;
    hasMedicalCondition: boolean;
    medicalCondition?: string;
    emergencyContact: { name: string; phone: string; relationship: string };
  }) => Promise<Onboarding>;
  changePassword: (payload: {
    currentPassword?: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<PortalUser>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  applyMe: (payload: {
    user: PortalUser;
    onboarding?: Onboarding | null;
    features?: StudentFeatures;
  }) => void;
};

export type { StudentUser };
