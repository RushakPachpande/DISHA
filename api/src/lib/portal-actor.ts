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
    mustChangePassword: actor.mustChangePassword,
  };
}

export async function loadPortalActor(req: AuthedRequest): Promise<PortalActor> {
  const id = req.auth?.sub;
  if (!id) throw new AppError(401, 'Unauthorized');
  const user = await prisma.adminUser.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      groupId: true,
      isActive: true,
      mustChangePassword: true,
      group: { select: { name: true, code: true } },
    },
  });
  if (!user || !user.isActive) throw new AppError(401, 'Unauthorized');
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    groupId: user.groupId,
    groupName: user.group?.name ?? null,
    groupCode: user.group?.code ?? null,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
  };
}

export async function requireMentorGroup(req: AuthedRequest): Promise<PortalActor & { groupId: string }> {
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
  return actor.role === 'admin';
}

export function isChairman(actor: { role: string }) {
  return actor.role === 'chairman';
}

export function isAdminPortalRole(actor: { role: string }) {
  return actor.role === 'admin' || actor.role === 'chairman';
}
