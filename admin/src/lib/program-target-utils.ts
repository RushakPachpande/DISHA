import { isSuperAdmin } from './auth-utils';

export function needsProgramTarget(
  user: {
    role?: string | null;
    courseId?: string | null;
  } | null,
): boolean {
  if (!user) return false;
  if (isSuperAdmin(user.role ?? undefined)) return true;
  return user.role === 'admin' && !user.courseId;
}

export function programTargetReady(
  scope: { collegeId: string; courseId: string } | null | undefined,
) {
  return Boolean(scope?.collegeId && scope?.courseId);
}
