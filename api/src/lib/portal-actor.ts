import { AdminRole } from '../generated/prisma/client.js';
import { AppError } from './errors.js';
import type { AuthedRequest } from '../middleware/auth.js';
import { findPortalUserById, portalActorFromIdentity } from './portal-identity.js';

export type PortalActor = {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  groupId: string | null;
  groupName: string | null;
  groupCode: string | null;
  courseId: string | null;
  collegeId: string | null;
  courseName: string | null;
  collegeName: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
};

export function publicPortalUser(actor: PortalActor) {
  return {
    id: actor.id,
    email: actor.email,
    name: actor.name,
    role: actor.role,
    groupId: actor.groupId,
    groupName: actor.groupName,
    group: actor.groupId
      ? { id: actor.groupId, name: actor.groupName ?? '', code: actor.groupCode ?? '' }
      : null,
    courseId: actor.courseId,
    collegeId: actor.collegeId,
    courseName: actor.courseName,
    collegeName: actor.collegeName,
    mustChangePassword: actor.mustChangePassword,
  };
}

export async function loadPortalActor(req: AuthedRequest): Promise<PortalActor> {
  const id = req.auth?.sub;
  if (!id) {
    throw new AppError(401, 'Sign in required. Your session is missing or expired.');
  }
  const user = await findPortalUserById(id, req.auth?.role);
  if (!user || !user.isActive) {
    throw new AppError(401, 'Admin account not found or inactive. Sign in again.');
  }
  return portalActorFromIdentity(user);
}

export async function requireMentorGroup(
  req: AuthedRequest,
): Promise<PortalActor & { groupId: string }> {
  const actor = await loadPortalActor(req);
  if (actor.role !== 'mentor') return actor as PortalActor & { groupId: string };
  if (!actor.groupId) {
    throw new AppError(403, 'No group is assigned to this mentor account');
  }
  return actor as PortalActor & { groupId: string };
}

export function isMentor(actor: { role: string }) {
  return actor.role === 'mentor';
}

export function isAdminRole(actor: { role: string }) {
  return actor.role === 'admin' || actor.role === 'super_admin';
}

export function isSuperAdmin(actor: { role: string }) {
  return actor.role === 'super_admin';
}

export function isChairman(actor: { role: string }) {
  return actor.role === 'chairman';
}

export function isHod(actor: { role: string }) {
  return actor.role === 'hod';
}

export function isAdminPortalRole(actor: { role: string }) {
  return (
    actor.role === 'admin' ||
    actor.role === 'chairman' ||
    actor.role === 'super_admin' ||
    actor.role === 'hod'
  );
}

export function isCourseScopedAdmin(actor: { role: string; courseId: string | null }) {
  return (actor.role === 'admin' || actor.role === 'hod') && Boolean(actor.courseId);
}

export function isLegacyGlobalAdmin(actor: { role: string; courseId: string | null }) {
  return actor.role === 'admin' && !actor.courseId;
}
