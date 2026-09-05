import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth } from '../../middleware/auth.js';
import { writeAudit } from '../../lib/audit.js';
import {
  confirmAdminPasswordSchema,
  verifyActingAdminPassword,
} from '../../lib/verify-admin-password.js';
import {
  assertCourseResource,
  contentWhere,
  requireProgramScope,
  scopeQuery,
  type ScopedRequest,
} from '../../lib/program-scope.js';

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  active: z.boolean().optional(),
});

export const specializationsRouter = Router();

specializationsRouter.get('/', async (req, res, next) => {
  try {
    const courseId = typeof req.query.courseId === 'string' ? req.query.courseId.trim() : '';
    if (!courseId) throw new AppError(400, 'courseId is required');
    const rows = await prisma.specialization.findMany({
      where: { active: true, courseId },
      orderBy: { name: 'asc' },
    });
    res.json({ specializations: rows });
  } catch (err) {
    next(err);
  }
});

specializationsRouter.get(
  '/all',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const rows = await prisma.specialization.findMany({
        where: contentWhere(scope),
        orderBy: { name: 'asc' },
      });
      res.json({ specializations: rows });
    } catch (err) {
      next(err);
    }
  },
);

specializationsRouter.post(
  '/',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(schema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const created = await prisma.specialization.create({
        data: { ...req.body, courseId: scope.courseId },
      });
      res.status(201).json({ specialization: created });
    } catch (err) {
      next(err);
    }
  },
);

specializationsRouter.patch(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(schema.partial()),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const existing = await prisma.specialization.findFirst({
        where: { id: req.params.id, ...contentWhere(scope) },
      });
      await assertCourseResource(scope, existing);
      const updated = await prisma.specialization.update({
        where: { id: existing!.id },
        data: req.body,
      });
      res.json({ specialization: updated });
    } catch (err) {
      next(err);
    }
  },
);

specializationsRouter.delete(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(confirmAdminPasswordSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Specialization id is required');
      await verifyActingAdminPassword(req.auth!.sub, req.body.password as string);
      const existing = await prisma.specialization.findFirst({
        where: { id, ...contentWhere(scope) },
        include: { _count: { select: { students: true } } },
      });
      await assertCourseResource(scope, existing);
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'specialization.delete',
        entityType: 'Specialization',
        entityId: existing!.id,
        metadata: {
          name: existing!.name,
          active: existing!.active,
          studentCount: existing!._count.students,
        },
      });
      await prisma.$transaction(async (tx) => {
        await tx.student.updateMany({
          where: { specializationId: existing!.id },
          data: { specializationId: null },
        });
        await tx.specialization.delete({ where: { id: existing!.id } });
      });
      res.json({ ok: true, unassignedStudentCount: existing!._count.students });
    } catch (err) {
      next(err);
    }
  },
);
