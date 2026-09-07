import { AdminRole } from '../generated/prisma/client.js';
import { AppError } from './errors.js';
import { prisma } from './prisma.js';
import type { AuthedRequest } from '../middleware/auth.js';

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
  const user = await prisma.adminUser.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      groupId: true,
      courseId: true,
      isActive: true,
      mustChangePassword: true,
      group: { select: { name: true, code: true } },
      course: {
        select: { id: true, name: true, collegeId: true, college: { select: { name: true } } },
      },
    },
  });
  if (!user || !user.isActive) {
    throw new AppError(401, 'Admin account not found or inactive. Sign in again.');
  }
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    groupId: user.groupId,
    groupName: user.group?.name ?? null,
    groupCode: user.group?.code ?? null,
    courseId: user.courseId,
    collegeId: user.course?.collegeId ?? null,
    courseName: user.course?.name ?? null,
    collegeName: user.course?.college?.name ?? null,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
  };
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
