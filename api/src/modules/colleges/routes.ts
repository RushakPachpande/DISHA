import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import {
  AuthedRequest,
  requireAdmin,
  requireAdminOrChairman,
  requireAuth,
  requireSuperAdmin,
} from '../../middleware/auth.js';
import { writeAudit } from '../../lib/audit.js';
import { getCollegeDeleteImpact, purgeCollege } from '../../lib/delete-college.js';
import { invalidateOverallIndividualCache } from '../../lib/leaderboard.js';
import {
  confirmAdminPasswordSchema,
  verifyActingAdminPassword,
} from '../../lib/verify-admin-password.js';
import {
  loadProgramWindow,
  seedDefaultSettings,
  upsertInductionWindow,
} from '../../lib/settings.js';

const ymdField = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.null()])
  .optional()
  .transform((value) => (value === '' ? null : value));

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  active: z.boolean().optional(),
});

const courseSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    code: z.string().trim().min(2).max(32),
    active: z.boolean().optional(),
    inductionStartDate: ymdField,
    inductionEndDate: ymdField,
  })
  .superRefine((value, ctx) => {
    const start = value.inductionStartDate;
    const end = value.inductionEndDate;
    if ((start && !end) || (!start && end)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Set both induction start and end dates, or clear both.',
        path: [start ? 'inductionEndDate' : 'inductionStartDate'],
      });
    }
    if (start && end && start > end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Start date must be on or before end date.',
        path: ['inductionStartDate'],
      });
    }
  });

const coursePatchSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    code: z.string().trim().min(2).max(32).optional(),
    active: z.boolean().optional(),
    inductionStartDate: ymdField,
    inductionEndDate: ymdField,
  })
  .superRefine((value, ctx) => {
    const start = value.inductionStartDate;
    const end = value.inductionEndDate;
    if ((start && !end) || (!start && end)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Set both induction start and end dates, or clear both.',
        path: [start ? 'inductionEndDate' : 'inductionStartDate'],
      });
    }
    if (start && end && start > end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Start date must be on or before end date.',
        path: ['inductionStartDate'],
      });
    }
  });

async function coursePayload(course: { id: string; name: string; code: string; active: boolean }) {
  const window = await loadProgramWindow(course.id);
  return {
    ...course,
    inductionStartDate: window.start,
    inductionEndDate: window.end,
  };
}

async function applyCourseDates(
  courseId: string,
  body: { inductionStartDate?: string | null; inductionEndDate?: string | null },
) {
  if (body.inductionStartDate === undefined && body.inductionEndDate === undefined) return;
  await upsertInductionWindow(
    courseId,
    body.inductionStartDate ?? null,
    body.inductionEndDate ?? null,
  );
}

export const collegesRouter = Router();

collegesRouter.get('/', async (_req, res, next) => {
  try {
    const rows = await prisma.college.findMany({
      where: { active: true },
      include: {
        courses: {
          where: { active: true },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, code: true, active: true },
        },
      },
      orderBy: { name: 'asc' },
    });
    res.json({ colleges: rows });
  } catch (err) {
    next(err);
  }
});

collegesRouter.get('/all', requireAuth, requireAdminOrChairman, async (_req, res, next) => {
  try {
    const rows = await prisma.college.findMany({
      include: {
        courses: {
          orderBy: { name: 'asc' },
          select: { id: true, name: true, code: true, active: true },
        },
      },
      orderBy: { name: 'asc' },
    });
    const colleges = await Promise.all(
      rows.map(async (college) => ({
        ...college,
        courses: await Promise.all(college.courses.map((course) => coursePayload(course))),
      })),
    );
    res.json({ colleges });
  } catch (err) {
    next(err);
  }
});

collegesRouter.post(
  '/',
  requireAuth,
  requireSuperAdmin,
  validateBody(schema),
  async (req, res, next) => {
    try {
      const created = await prisma.college.create({ data: req.body });
      res.status(201).json({ college: created });
    } catch (err) {
      next(err);
    }
  },
);

collegesRouter.patch(
  '/:id',
  requireAuth,
  requireSuperAdmin,
  validateBody(schema.partial()),
  async (req, res, next) => {
    try {
      const existing = await prisma.college.findUnique({ where: { id: req.params.id } });
      if (!existing) throw new AppError(404, 'College not found');
      const updated = await prisma.college.update({ where: { id: existing.id }, data: req.body });
      res.json({ college: updated });
    } catch (err) {
      next(err);
    }
  },
);

collegesRouter.get('/:id/impact', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const impact = await getCollegeDeleteImpact(req.params.id);
    res.json({ impact });
  } catch (err) {
    next(err);
  }
});

collegesRouter.post(
  '/:id/purge',
  requireAuth,
  requireSuperAdmin,
  validateBody(confirmAdminPasswordSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const id = req.params.id;
      if (!id) throw new AppError(400, 'College id is required');
      await verifyActingAdminPassword(req.auth!.sub, req.body.password as string);
      const existing = await prisma.college.findUnique({
        where: { id },
        include: { courses: { select: { id: true, name: true, code: true } } },
      });
      if (!existing) throw new AppError(404, 'College not found');
      const impact = await getCollegeDeleteImpact(id);
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: req.auth!.role,
        action: 'college.purge',
        entityType: 'College',
        entityId: id,
        metadata: {
          name: existing.name,
          active: existing.active,
          courses: existing.courses.map((course) => ({
            id: course.id,
            name: course.name,
            code: course.code,
          })),
          impact,
        },
      });
      const courseIds = existing.courses.map((course) => course.id);
      await purgeCollege(id);
      for (const courseId of courseIds) invalidateOverallIndividualCache(courseId);
      res.json({ ok: true, impact });
    } catch (err) {
      next(err);
    }
  },
);

collegesRouter.delete('/:id', requireAuth, requireSuperAdmin, async (req, res, next) => {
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

collegesRouter.get('/:collegeId/courses', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const college = await prisma.college.findUnique({ where: { id: req.params.collegeId } });
    if (!college) throw new AppError(404, 'College not found');
    const courses = await prisma.course.findMany({
      where: { collegeId: college.id },
      orderBy: { name: 'asc' },
    });
    res.json({ courses: await Promise.all(courses.map((course) => coursePayload(course))) });
  } catch (err) {
    next(err);
  }
});

collegesRouter.post(
  '/:collegeId/courses',
  requireAuth,
  requireSuperAdmin,
  validateBody(courseSchema),
  async (req, res, next) => {
    try {
      const college = await prisma.college.findUnique({ where: { id: req.params.collegeId } });
      if (!college) throw new AppError(404, 'College not found');
      const body = req.body as z.infer<typeof courseSchema>;
      const created = await prisma.course.create({
        data: {
          collegeId: college.id,
          name: body.name,
          code: body.code,
          active: body.active ?? true,
        },
      });
      await seedDefaultSettings(created.id);
      await applyCourseDates(created.id, body);
      res.status(201).json({ course: await coursePayload(created) });
    } catch (err) {
      next(err);
    }
  },
);

collegesRouter.patch(
  '/courses/:courseId',
  requireAuth,
  requireSuperAdmin,
  validateBody(coursePatchSchema),
  async (req, res, next) => {
    try {
      const existing = await prisma.course.findUnique({ where: { id: req.params.courseId } });
      if (!existing) throw new AppError(404, 'Course not found');
      const body = req.body as z.infer<typeof coursePatchSchema>;
      const { inductionStartDate, inductionEndDate, ...courseData } = body;
      const updated = await prisma.course.update({ where: { id: existing.id }, data: courseData });
      await applyCourseDates(updated.id, { inductionStartDate, inductionEndDate });
      res.json({ course: await coursePayload(updated) });
    } catch (err) {
      next(err);
    }
  },
);

collegesRouter.delete(
  '/courses/:courseId',
  requireAuth,
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const existing = await prisma.course.findUnique({ where: { id: req.params.courseId } });
      if (!existing) throw new AppError(404, 'Course not found');
      const updated = await prisma.course.update({
        where: { id: existing.id },
        data: { active: false },
      });
      res.json({ course: updated });
    } catch (err) {
      next(err);
    }
  },
);
