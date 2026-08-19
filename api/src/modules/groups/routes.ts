import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireStaff } from '../../middleware/auth.js';
import { loadPortalActor } from '../../lib/portal-actor.js';
import { getSettings } from '../../lib/settings.js';
import { buildGroupScoreHistory } from '../../lib/score-history.js';
import { realStudentWhere } from '../../lib/real-student.js';

const schema = z.object({
  code: z.string().trim().min(1).max(16).optional(),
  name: z.string().trim().min(2).max(80),
  capacity: z.number().int().min(1).max(200).optional(),
  active: z.boolean().optional(),
});

export const groupsRouter = Router();

groupsRouter.get('/', requireAuth, async (_req, res, next) => {
  try {
    const groups = await prisma.group.findMany({
      where: { active: true },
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
      })),
    });
  } catch (err) {
    next(err);
  }
});

groupsRouter.get('/all', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const groups = await prisma.group.findMany({
      include: {
        _count: { select: { students: { where: realStudentWhere } } },
        students: { where: realStudentWhere, select: { id: true, fullName: true, email: true } },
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
      })),
    });
  } catch (err) {
    next(err);
  }
});

groupsRouter.post('/', requireAuth, requireAdmin, validateBody(schema), async (req, res, next) => {
  try {
    const settings = await getSettings();
    const count = await prisma.group.count();
    const code = (req.body as z.infer<typeof schema>).code ?? `G${String(count + 1).padStart(2, '0')}`;
    const created = await prisma.group.create({
      data: {
        code,
        name: req.body.name,
        capacity: req.body.capacity ?? settings.defaultGroupCapacity,
        active: req.body.active ?? true,
      },
    });
    res.status(201).json({ group: created });
  } catch (err) {
    next(err);
  }
});

groupsRouter.get('/:id/history', requireAuth, requireStaff, async (req: AuthedRequest, res, next) => {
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
});

groupsRouter.patch('/:id', requireAuth, requireAdmin, validateBody(schema.partial()), async (req, res, next) => {
  try {
    const existing = await prisma.group.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError(404, 'Group not found');
    if (req.body.capacity != null) {
      const memberCount = await prisma.student.count({ where: { groupId: existing.id, ...realStudentWhere } });
      if (req.body.capacity < memberCount) {
        throw new AppError(400, `Capacity cannot be below current occupancy (${memberCount})`);
      }
    }
    const updated = await prisma.group.update({ where: { id: existing.id }, data: req.body });
    res.json({ group: updated });
  } catch (err) {
    next(err);
  }
});
