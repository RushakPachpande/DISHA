import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { requireAdmin, requireAuth } from '../../middleware/auth.js';

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  active: z.boolean().optional(),
});

export const collegesRouter = Router();

collegesRouter.get('/', async (_req, res, next) => {
  try {
    const rows = await prisma.college.findMany({
      where: { active: true },
      orderBy: { name: 'asc' },
    });
    res.json({ colleges: rows });
  } catch (err) {
    next(err);
  }
});

collegesRouter.get('/all', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const rows = await prisma.college.findMany({ orderBy: { name: 'asc' } });
    res.json({ colleges: rows });
  } catch (err) {
    next(err);
  }
});

collegesRouter.post('/', requireAuth, requireAdmin, validateBody(schema), async (req, res, next) => {
  try {
    const created = await prisma.college.create({ data: req.body });
    res.status(201).json({ college: created });
  } catch (err) {
    next(err);
  }
});

collegesRouter.patch('/:id', requireAuth, requireAdmin, validateBody(schema.partial()), async (req, res, next) => {
  try {
    const existing = await prisma.college.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError(404, 'College not found');
    const updated = await prisma.college.update({ where: { id: existing.id }, data: req.body });
    res.json({ college: updated });
  } catch (err) {
    next(err);
  }
});

collegesRouter.delete('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    await prisma.college.update({
      where: { id: req.params.id },
      data: { active: false },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
