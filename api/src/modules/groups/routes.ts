import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import {
  AuthedRequest,
  requireAdmin,
  requireAuth,
  requireStaffOrChairman,
} from '../../middleware/auth.js';
import { loadPortalActor } from '../../lib/portal-actor.js';
import { getSettings } from '../../lib/settings.js';
import { buildGroupScoreHistory } from '../../lib/score-history.js';
import { realStudentWhere } from '../../lib/real-student.js';
import { writeAudit } from '../../lib/audit.js';
import { invalidateOverallIndividualCache } from '../../lib/leaderboard.js';
import {
  confirmAdminPasswordSchema,
  verifyActingAdminPassword,
} from '../../lib/verify-admin-password.js';
import {
  assertCourseResource,
  groupWhere,
  requireProgramScope,
  resolveAdminProgramFilter,
  resolveStudentProgramScope,
  scopeQuery,
  type ScopedRequest,
} from '../../lib/program-scope.js';
import { isAdminPortalRole } from '../../lib/jwt.js';
import { emitInvalidate } from '../../socket/emitter.js';

const schema = z.object({
  code: z.string().trim().min(1).max(16).optional(),
  name: z.string().trim().min(2).max(80),
  capacity: z.number().int().min(1).max(200).optional(),
  active: z.boolean().optional(),
});

export const groupsRouter = Router();

groupsRouter.get('/', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const where: { active: boolean; courseId?: string | { in: string[] } } = { active: true };
    if (req.auth?.role === 'student') {
      const scope = await resolveStudentProgramScope(req.auth.sub);
      where.courseId = scope.courseId;
    } else if (isAdminPortalRole(req.auth?.role)) {
      try {
        const filter = await resolveAdminProgramFilter(req);
        if (filter.courseIds.length === 1) {
          where.courseId = filter.courseIds[0]!;
        } else if (filter.courseIds.length > 1) {
          where.courseId = { in: filter.courseIds };
        }
      } catch {
        // No filter/scope on request — list all active groups (legacy callers)
      }
    }
    const groups = await prisma.group.findMany({
      where,
      include: { _count: { select: { students: { where: realStudentWhere } } } },
      orderBy: { code: 'asc' },
    });
    res.json({
      groups: groups.map((g) => ({
        id: g.id,
        code: g.code,
        name: g.name,
        capacity: g.capacity,
        memberCount: g._count.students,
        full: g._count.students >= g.capacity,
        active: g.active,
        courseId: g.courseId,
      })),
    });
  } catch (err) {
    next(err);
  }
});

groupsRouter.get(
  '/all',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const groups = await prisma.group.findMany({
        where: groupWhere(scope),
        include: {
          _count: { select: { students: { where: realStudentWhere } } },
          students: { where: realStudentWhere, select: { id: true, fullName: true, email: true } },
          mentor: { select: { id: true, name: true, email: true } },
        },
        orderBy: { code: 'asc' },
      });
      res.json({
        groups: groups.map((g) => ({
          id: g.id,
          code: g.code,
          name: g.name,
          capacity: g.capacity,
          memberCount: g._count.students,
          full: g._count.students >= g.capacity,
          active: g.active,
          students: g.students,
          mentor: g.mentor,
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

groupsRouter.post(
  '/',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(schema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const settings = await getSettings(scope.courseId);
      const count = await prisma.group.count({ where: groupWhere(scope) });
      const code =
        (req.body as z.infer<typeof schema>).code ?? `G${String(count + 1).padStart(2, '0')}`;
      const created = await prisma.group.create({
        data: {
          courseId: scope.courseId,
          code,
          name: req.body.name,
          capacity: req.body.capacity ?? settings.defaultGroupCapacity,
          active: req.body.active ?? true,
        },
      });
      emitInvalidate(
        { courseId: scope.courseId },
        { tags: ['groups', 'dashboard'], courseId: scope.courseId, ids: [created.id] },
      );
      res.status(201).json({ group: created });
    } catch (err) {
      next(err);
    }
  },
);

groupsRouter.get(
  '/:id/history',
  requireAuth,
  requireStaffOrChairman,
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = await loadPortalActor(req);
      if (actor.role === 'mentor' && actor.groupId !== req.params.id) {
        throw new AppError(403, 'You can only view detailed scores for your assigned group');
      }
      const history = await buildGroupScoreHistory(req.params.id);
      res.json(history);
    } catch (err) {
      next(err);
    }
  },
);

groupsRouter.patch(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(schema.partial()),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const existing = await prisma.group.findFirst({
        where: { id: req.params.id, ...groupWhere(scope) },
      });
      await assertCourseResource(scope, existing);
      if (req.body.capacity != null) {
        const memberCount = await prisma.student.count({
          where: { groupId: existing!.id, ...realStudentWhere },
        });
        if (req.body.capacity < memberCount) {
          throw new AppError(400, `Capacity cannot be below current occupancy (${memberCount})`);
        }
      }
      const updated = await prisma.group.update({ where: { id: existing!.id }, data: req.body });
      emitInvalidate(
        { courseId: scope.courseId },
        { tags: ['groups', 'dashboard'], courseId: scope.courseId, ids: [updated.id] },
      );
      res.json({ group: updated });
    } catch (err) {
      next(err);
    }
  },
);

groupsRouter.delete(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(confirmAdminPasswordSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Group id is required');
      await verifyActingAdminPassword(req.auth!.sub, req.body.password as string);
      const existing = await prisma.group.findFirst({
        where: { id, ...groupWhere(scope) },
        include: {
          _count: { select: { students: true } },
          mentor: { select: { id: true, name: true, email: true } },
        },
      });
      await assertCourseResource(scope, existing);
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'group.delete',
        entityType: 'Group',
        entityId: existing!.id,
        metadata: {
          name: existing!.name,
          code: existing!.code,
          studentCount: existing!._count.students,
          mentorId: existing!.mentor?.id ?? null,
          mentorEmail: existing!.mentor?.email ?? null,
        },
      });
      await prisma.$transaction(async (tx) => {
        await tx.student.updateMany({
          where: { groupId: existing!.id },
          data: { groupId: null, groupSelectionLocked: false, groupSelectedAt: null },
        });
        await tx.mentorUser.updateMany({
          where: { groupId: existing!.id },
          data: { groupId: null },
        });
        await tx.group.delete({ where: { id: existing!.id } });
      });
      invalidateOverallIndividualCache(scope.courseId);
      emitInvalidate(
        { courseId: scope.courseId },
        {
          tags: ['groups', 'students', 'dashboard', 'leaderboards'],
          courseId: scope.courseId,
          ids: [existing!.id],
        },
      );
      res.json({
        ok: true,
        unassignedStudentCount: existing!._count.students,
        unassignedMentor: Boolean(existing!.mentor),
      });
    } catch (err) {
      next(err);
    }
  },
);
