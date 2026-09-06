import type { AdminUser } from './auth-types';

export function isAdminPortalRole(role: string | undefined) {
  return role === 'admin' || role === 'chairman' || role === 'super_admin';
}

export function isMutatingAdminRole(role: string | undefined) {
  return role === 'admin' || role === 'super_admin';
}

export function isSuperAdmin(role: string | undefined) {
  return role === 'super_admin';
}

export function isCourseScopedAdmin(user: AdminUser | null | undefined) {
  return user?.role === 'admin' && Boolean(user.courseId);
}
