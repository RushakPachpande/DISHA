import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth } from '../../middleware/auth.js';
import { writeAudit } from '../../lib/audit.js';
import { confirmAdminPasswordSchema, verifyActingAdminPassword } from '../../lib/verify-admin-password.js';

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  active: z.boolean().optional(),
});

export const specializationsRouter = Router();

specializationsRouter.get('/', async (_req, res, next) => {
  try {
    const rows = await prisma.specialization.findMany({
      where: { active: true },
      orderBy: { name: 'asc' },
    });
    res.json({ specializations: rows });
  } catch (err) {
    next(err);
  }
});

specializationsRouter.get('/all', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const rows = await prisma.specialization.findMany({ orderBy: { name: 'asc' } });
    res.json({ specializations: rows });
  } catch (err) {
    next(err);
  }
});

specializationsRouter.post('/', requireAuth, requireAdmin, validateBody(schema), async (req, res, next) => {
  try {
    const created = await prisma.specialization.create({ data: req.body });
    res.status(201).json({ specialization: created });
  } catch (err) {
    next(err);
  }
});

specializationsRouter.patch('/:id', requireAuth, requireAdmin, validateBody(schema.partial()), async (req, res, next) => {
  try {
    const existing = await prisma.specialization.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError(404, 'Specialization not found');
    const updated = await prisma.specialization.update({ where: { id: existing.id }, data: req.body });
    res.json({ specialization: updated });
  } catch (err) {
    next(err);
  }
});

specializationsRouter.delete(
  '/:id',
  requireAuth,
  requireAdmin,
  validateBody(confirmAdminPasswordSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Specialization id is required');
      await verifyActingAdminPassword(req.auth!.sub, req.body.password as string);
      const existing = await prisma.specialization.findUnique({
        where: { id },
        include: { _count: { select: { students: true } } },
      });
      if (!existing) throw new AppError(404, 'Specialization not found');
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'specialization.delete',
        entityType: 'Specialization',
        entityId: existing.id,
        metadata: {
          name: existing.name,
          active: existing.active,
          studentCount: existing._count.students,
        },
      });
      await prisma.$transaction(async (tx) => {
        await tx.student.updateMany({
          where: { specializationId: existing.id },
          data: { specializationId: null },
        });
        await tx.specialization.delete({ where: { id: existing.id } });
      });
      res.json({ ok: true, unassignedStudentCount: existing._count.students });
    } catch (err) {
      next(err);
    }
  },
);
