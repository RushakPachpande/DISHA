import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { requireAdmin, requireAuth } from '../../middleware/auth.js';

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  active: z.boolean().optional(),
});

export const specializationsRouter = Router();

specializationsRouter.get('/', requireAuth, async (_req, res, next) => {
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

specializationsRouter.delete('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    await prisma.specialization.update({
      where: { id: req.params.id },
      data: { active: false },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
