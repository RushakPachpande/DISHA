export type AdminUser = {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'chairman' | 'super_admin' | 'hod';
  groupId?: string | null;
  groupName?: string | null;
  courseId?: string | null;
  collegeId?: string | null;
  courseName?: string | null;
  collegeName?: string | null;
  mustChangePassword?: boolean;
};

export type AuthState = {
  token: string | null;
  user: AdminUser | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<AdminUser>;
  logout: () => Promise<void>;
  changePassword: (payload: {
    currentPassword?: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<AdminUser>;
  /** Replace access JWT after server-side sessionVersion bump (e.g. sign-out-all). */
  replaceAccessToken: (nextToken: string) => void;
};
