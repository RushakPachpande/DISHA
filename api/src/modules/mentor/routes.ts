import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireStaff } from '../../middleware/auth.js';
import { writeAudit } from '../../lib/audit.js';
import { requireMentorGroup, loadPortalActor } from '../../lib/portal-actor.js';
import {
  activityHasGroup,
  activityHasIndividual,
  groupMax,
  individualMax,
} from '../../lib/activity-caps.js';
import { assertMarksInRange } from '../../lib/activity-scores.js';
import { calendarYmd, istDateOnly, istDayBounds, istYmd } from '../../lib/ist-date.js';
import { invalidateOverallIndividualCache } from '../../lib/leaderboard.js';
import { realActiveStudentWhere } from '../../lib/real-student.js';

export const mentorRouter = Router();

const draftSchema = z.object({
  individual: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        marks: z.number().int(),
        remarks: z.string().trim().max(500).optional().nullable(),
      }),
    )
    .optional(),
  group: z
    .object({
      marks: z.number().int(),
      remarks: z.string().trim().max(500).optional().nullable(),
    })
    .optional()
    .nullable(),
});

const dailyDraftSchema = z.object({
  date: z.string().optional(),
  responses: z.array(
    z.object({
      fieldId: z.string().uuid(),
      value: z.string().max(8000),
    }),
  ),
});

function appliesToGroup(
  activity: { applicableGroups: { groupId: string }[] },
  groupId: string,
) {
  if (activity.applicableGroups.length === 0) return true;
  return activity.applicableGroups.some((g) => g.groupId === groupId);
}

async function loadApplicableActivity(activityId: string, groupId: string) {
  const activity = await prisma.activity.findUnique({
    where: { id: activityId },
    include: { applicableGroups: true },
  });
  if (!activity) throw new AppError(404, 'Activity not found');
  if (activity.status === 'draft') throw new AppError(404, 'Activity not found');
  if (!appliesToGroup(activity, groupId)) {
    throw new AppError(403, 'This activity is not assigned to your group');
  }
  return activity;
}

async function upsertEvaluation(input: {
  activityId: string;
  groupId: string;
  mentorId: string;
}) {
  return prisma.activityEvaluation.upsert({
    where: {
      activityId_groupId: { activityId: input.activityId, groupId: input.groupId },
    },
    create: {
      activityId: input.activityId,
      groupId: input.groupId,
      mentorId: input.mentorId,
      status: 'draft',
    },
    update: { mentorId: input.mentorId },
    include: { individualLines: true, groupLine: true },
  });
}

async function writeDraftLines(
  evaluationId: string,
  activity: { type: 'individual' | 'group' | 'both'; maxMarks: number; maxIndividualMarks: number | null; maxGroupMarks: number | null },
  groupId: string,
  body: z.infer<typeof draftSchema>,
) {
  if (activityHasIndividual(activity.type) && body.individual) {
    const members = await prisma.student.findMany({
      where: { groupId, ...realActiveStudentWhere },
      select: { id: true },
    });
    const allowed = new Set(members.map((m) => m.id));
    const max = individualMax(activity);
    for (const line of body.individual) {
      if (!allowed.has(line.studentId)) {
        throw new AppError(403, 'You can only score students in your assigned group');
      }
      assertMarksInRange(line.marks, max);
    }
    await prisma.activityEvaluationIndividual.deleteMany({ where: { evaluationId } });
    if (body.individual.length) {
      await prisma.activityEvaluationIndividual.createMany({
        data: body.individual.map((line) => ({
          evaluationId,
          studentId: line.studentId,
          marks: line.marks,
          remarks: line.remarks?.trim() || null,
        })),
      });
    }
  }

  if (activityHasGroup(activity.type) && body.group) {
    assertMarksInRange(body.group.marks, groupMax(activity));
    await prisma.activityEvaluationGroup.upsert({
      where: { evaluationId },
      create: {
        evaluationId,
        marks: body.group.marks,
        remarks: body.group.remarks?.trim() || null,
      },
      update: {
        marks: body.group.marks,
        remarks: body.group.remarks?.trim() || null,
      },
    });
  } else if (activityHasGroup(activity.type) && body.group === null) {
    await prisma.activityEvaluationGroup.deleteMany({ where: { evaluationId } });
  }
}

async function publishEvaluationToLedger(evaluationId: string, activityId: string, groupId: string) {
  const evaluation = await prisma.activityEvaluation.findUnique({
    where: { id: evaluationId },
    include: { individualLines: true, groupLine: true, activity: true },
  });
  if (!evaluation) throw new AppError(404, 'Evaluation not found');

  if (activityHasIndividual(evaluation.activity.type)) {
    for (const line of evaluation.individualLines) {
      await prisma.individualActivityScore.upsert({
        where: {
          activityId_studentId: { activityId, studentId: line.studentId },
        },
        create: {
          activityId,
          studentId: line.studentId,
          marks: line.marks,
          remarks: line.remarks,
        },
        update: { marks: line.marks, remarks: line.remarks },
      });
    }
  }

  if (activityHasGroup(evaluation.activity.type) && evaluation.groupLine) {
    await prisma.groupActivityScore.upsert({
      where: { activityId_groupId: { activityId, groupId } },
      create: {
        activityId,
        groupId,
        marks: evaluation.groupLine.marks,
        remarks: evaluation.groupLine.remarks,
      },
      update: { marks: evaluation.groupLine.marks, remarks: evaluation.groupLine.remarks },
    });
  }

  invalidateOverallIndividualCache();
}

function serializeField(field: {
  id: string;
  label: string;
  type: string;
  required: boolean;
  options: Prisma.JsonValue | null;
  orderIndex: number;
  active: boolean;
}) {
  return {
    id: field.id,
    label: field.label,
    type: field.type,
    required: field.required,
    options: field.options,
    orderIndex: field.orderIndex,
    active: field.active,
  };
}

mentorRouter.get('/home', requireAuth, requireStaff, async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    if (actor.role !== 'mentor') throw new AppError(403, 'Forbidden');
    const today = istDayBounds();
    const [memberCount, activities, todayDash] = await Promise.all([
      prisma.student.count({ where: { groupId: actor.groupId, ...realActiveStudentWhere } }),
      prisma.activity.findMany({
        where: { status: { in: ['active', 'completed'] } },
        include: {
          applicableGroups: true,
          evaluations: { where: { groupId: actor.groupId } },
        },
        orderBy: [{ activityDate: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.mentorDashboardSubmission.findUnique({
        where: {
          groupId_submissionDate: {
            groupId: actor.groupId,
            submissionDate: today.start,
          },
        },
      }),
    ]);
    const mine = activities.filter((a) => appliesToGroup(a, actor.groupId));
    const pending = mine.filter((a) => a.evaluations[0]?.status !== 'submitted');
    const completed = mine.filter((a) => a.evaluations[0]?.status === 'submitted');
    const upcoming = mine.filter((a) => calendarYmd(a.activityDate) >= today.ymd);
    res.json({
      mentor: {
        id: actor.id,
        name: actor.name,
        groupId: actor.groupId,
        groupName: actor.groupName,
        memberCount,
      },
      evaluations: {
        pending: pending.length,
        completed: completed.length,
        upcoming: upcoming.length,
      },
      activities: mine.slice(0, 8).map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        activityDate: calendarYmd(a.activityDate),
        status: a.status,
        evaluationStatus: a.evaluations[0]?.status ?? 'pending',
      })),
      dailyDashboard: {
        date: today.ymd,
        status: todayDash?.status ?? 'missing',
      },
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.get('/activities', requireAuth, requireStaff, async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    if (actor.role !== 'mentor') throw new AppError(403, 'Forbidden');
    const activities = await prisma.activity.findMany({
      where: { status: { in: ['active', 'completed'] } },
      include: {
        applicableGroups: true,
        evaluations: { where: { groupId: actor.groupId } },
      },
      orderBy: [{ activityDate: 'desc' }, { createdAt: 'desc' }],
    });
    res.json({
      activities: activities.filter((a) => appliesToGroup(a, actor.groupId)).map((a) => ({
        id: a.id,
        name: a.name,
        description: a.description,
        type: a.type,
        maxIndividualMarks: a.maxIndividualMarks,
        maxGroupMarks: a.maxGroupMarks,
        activityDate: calendarYmd(a.activityDate),
        status: a.status,
        evaluationStatus: a.evaluations[0]?.status ?? 'pending',
        submittedAt: a.evaluations[0]?.submittedAt ?? null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.get('/activities/:id', requireAuth, requireStaff, async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    if (actor.role !== 'mentor') throw new AppError(403, 'Forbidden');
    const activity = await loadApplicableActivity(req.params.id, actor.groupId);
    const [students, evaluation] = await Promise.all([
      prisma.student.findMany({
        where: { groupId: actor.groupId, ...realActiveStudentWhere },
        select: { id: true, fullName: true, email: true },
        orderBy: [{ fullName: 'asc' }, { email: 'asc' }],
      }),
      prisma.activityEvaluation.findUnique({
        where: { activityId_groupId: { activityId: activity.id, groupId: actor.groupId } },
        include: { individualLines: true, groupLine: true },
      }),
    ]);
    const lineByStudent = new Map((evaluation?.individualLines ?? []).map((l) => [l.studentId, l]));
    res.json({
      activity: {
        id: activity.id,
        name: activity.name,
        description: activity.description,
        type: activity.type,
        maxIndividualMarks: activityHasIndividual(activity.type) ? individualMax(activity) : null,
        maxGroupMarks: activityHasGroup(activity.type) ? groupMax(activity) : null,
        activityDate: calendarYmd(activity.activityDate),
        status: activity.status,
      },
      group: { id: actor.groupId, name: actor.groupName },
      evaluation: {
        status: evaluation?.status ?? 'pending',
        submittedAt: evaluation?.submittedAt ?? null,
        locked: evaluation?.status === 'submitted',
        individual: activityHasIndividual(activity.type)
          ? students.map((s) => {
              const line = lineByStudent.get(s.id);
              return {
                studentId: s.id,
                fullName: s.fullName?.trim() || s.email,
                email: s.email,
                marks: line?.marks ?? null,
                remarks: line?.remarks ?? null,
              };
            })
          : [],
        group: activityHasGroup(activity.type)
          ? {
              marks: evaluation?.groupLine?.marks ?? null,
              remarks: evaluation?.groupLine?.remarks ?? null,
            }
          : null,
      },
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.put(
  '/activities/:id/draft',
  requireAuth,
  requireStaff,
  validateBody(draftSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = await requireMentorGroup(req);
      if (actor.role !== 'mentor') throw new AppError(403, 'Forbidden');
      const activity = await loadApplicableActivity(req.params.id, actor.groupId);
      const existing = await prisma.activityEvaluation.findUnique({
        where: { activityId_groupId: { activityId: activity.id, groupId: actor.groupId } },
      });
      if (existing?.status === 'submitted') {
        throw new AppError(403, 'This evaluation is locked. Ask an administrator to unlock it.');
      }
      const evaluation = await upsertEvaluation({
        activityId: activity.id,
        groupId: actor.groupId,
        mentorId: actor.id,
      });
      await writeDraftLines(evaluation.id, activity, actor.groupId, req.body as z.infer<typeof draftSchema>);
      const saved = await prisma.activityEvaluation.findUnique({
        where: { id: evaluation.id },
        include: { individualLines: true, groupLine: true },
      });
      res.json({ evaluation: saved });
    } catch (err) {
      next(err);
    }
  },
);

mentorRouter.post(
  '/activities/:id/submit',
  requireAuth,
  requireStaff,
  validateBody(draftSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = await requireMentorGroup(req);
      if (actor.role !== 'mentor') throw new AppError(403, 'Forbidden');
      const activity = await loadApplicableActivity(req.params.id, actor.groupId);
      const existing = await prisma.activityEvaluation.findUnique({
        where: { activityId_groupId: { activityId: activity.id, groupId: actor.groupId } },
      });
      if (existing?.status === 'submitted') {
        throw new AppError(403, 'This evaluation is locked. Ask an administrator to unlock it.');
      }
      const evaluation = await upsertEvaluation({
        activityId: activity.id,
        groupId: actor.groupId,
        mentorId: actor.id,
      });
      await writeDraftLines(evaluation.id, activity, actor.groupId, req.body as z.infer<typeof draftSchema>);

      const filled = await prisma.activityEvaluation.findUnique({
        where: { id: evaluation.id },
        include: { individualLines: true, groupLine: true },
      });
      if (activityHasIndividual(activity.type)) {
        const members = await prisma.student.count({
          where: { groupId: actor.groupId, ...realActiveStudentWhere },
        });
        if ((filled?.individualLines.length ?? 0) < members) {
          throw new AppError(400, 'Enter marks for every student in your group before submitting');
        }
      }
      if (activityHasGroup(activity.type) && !filled?.groupLine) {
        throw new AppError(400, 'Enter group marks before submitting');
      }

      await publishEvaluationToLedger(evaluation.id, activity.id, actor.groupId);
      const submitted = await prisma.activityEvaluation.update({
        where: { id: evaluation.id },
        data: { status: 'submitted', submittedAt: new Date(), unlockedAt: null, unlockedBy: null },
        include: { individualLines: true, groupLine: true },
      });
      await writeAudit({
        actorId: actor.id,
        actorRole: 'mentor',
        action: 'evaluation.submit',
        entityType: 'ActivityEvaluation',
        entityId: submitted.id,
        metadata: { activityId: activity.id, groupId: actor.groupId },
      });
      res.json({ evaluation: submitted });
    } catch (err) {
      next(err);
    }
  },
);

mentorRouter.post(
  '/activities/:id/unlock/:groupId',
  requireAuth,
  requireAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const evaluation = await prisma.activityEvaluation.findUnique({
        where: {
          activityId_groupId: { activityId: req.params.id, groupId: req.params.groupId },
        },
      });
      if (!evaluation) throw new AppError(404, 'Evaluation not found');
      const unlocked = await prisma.activityEvaluation.update({
        where: { id: evaluation.id },
        data: { status: 'draft', unlockedAt: new Date(), unlockedBy: req.auth!.sub },
      });
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'evaluation.unlock',
        entityType: 'ActivityEvaluation',
        entityId: unlocked.id,
        metadata: { activityId: req.params.id, groupId: req.params.groupId },
      });
      res.json({ evaluation: unlocked });
    } catch (err) {
      next(err);
    }
  },
);

mentorRouter.get('/dashboard/fields', requireAuth, requireStaff, async (_req, res, next) => {
  try {
    const fields = await prisma.mentorDashboardField.findMany({
      where: { active: true },
      orderBy: { orderIndex: 'asc' },
    });
    res.json({ fields: fields.map(serializeField) });
  } catch (err) {
    next(err);
  }
});

mentorRouter.get('/dashboard', requireAuth, requireStaff, async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    if (actor.role !== 'mentor') throw new AppError(403, 'Forbidden');
    const ymd = typeof req.query.date === 'string' && req.query.date ? calendarYmd(req.query.date) : istYmd();
    const date = istDateOnly(ymd);
    const [fields, submission] = await Promise.all([
      prisma.mentorDashboardField.findMany({ where: { active: true }, orderBy: { orderIndex: 'asc' } }),
      prisma.mentorDashboardSubmission.findUnique({
        where: { groupId_submissionDate: { groupId: actor.groupId, submissionDate: date } },
        include: { responses: true },
      }),
    ]);
    res.json({
      date: ymd,
      group: { id: actor.groupId, name: actor.groupName },
      fields: fields.map(serializeField),
      submission: submission
        ? {
            id: submission.id,
            status: submission.status,
            submittedAt: submission.submittedAt,
            locked: submission.status === 'submitted',
            responses: submission.responses.map((r) => ({ fieldId: r.fieldId, value: r.value })),
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.get('/dashboard/history', requireAuth, requireStaff, async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    if (actor.role !== 'mentor') throw new AppError(403, 'Forbidden');
    const rows = await prisma.mentorDashboardSubmission.findMany({
      where: { groupId: actor.groupId },
      orderBy: { submissionDate: 'desc' },
      take: 60,
    });
    res.json({
      submissions: rows.map((s) => ({
        id: s.id,
        date: calendarYmd(s.submissionDate),
        status: s.status,
        submittedAt: s.submittedAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

async function saveDailyResponses(
  submissionId: string,
  responses: { fieldId: string; value: string }[],
  requireComplete: boolean,
) {
  const fields = await prisma.mentorDashboardField.findMany({ where: { active: true } });
  const fieldById = new Map(fields.map((f) => [f.id, f]));
  for (const row of responses) {
    const field = fieldById.get(row.fieldId);
    if (!field) throw new AppError(400, 'Unknown dashboard field');
    if (field.required && requireComplete && !row.value.trim()) {
      throw new AppError(400, `“${field.label}” is required`);
    }
  }
  if (requireComplete) {
    for (const field of fields) {
      if (!field.required) continue;
      const row = responses.find((r) => r.fieldId === field.id);
      if (!row || !row.value.trim()) {
        throw new AppError(400, `“${field.label}” is required`);
      }
    }
  }
  await prisma.mentorDashboardResponse.deleteMany({ where: { submissionId } });
  const filled = responses.filter((r) => r.value.trim());
  if (filled.length) {
    await prisma.mentorDashboardResponse.createMany({
      data: filled.map((r) => ({
        submissionId,
        fieldId: r.fieldId,
        value: r.value.trim(),
      })),
    });
  }
}

mentorRouter.put(
  '/dashboard/draft',
  requireAuth,
  requireStaff,
  validateBody(dailyDraftSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = await requireMentorGroup(req);
      if (actor.role !== 'mentor') throw new AppError(403, 'Forbidden');
      const body = req.body as z.infer<typeof dailyDraftSchema>;
      const ymd = body.date ? calendarYmd(body.date) : istYmd();
      if (ymd !== istYmd()) {
        throw new AppError(400, 'You can only edit today’s daily dashboard');
      }
      const date = istDateOnly(ymd);
      const existing = await prisma.mentorDashboardSubmission.findUnique({
        where: { groupId_submissionDate: { groupId: actor.groupId, submissionDate: date } },
      });
      if (existing?.status === 'submitted') {
        throw new AppError(403, 'Today’s dashboard is locked');
      }
      const submission = existing
        ? existing
        : await prisma.mentorDashboardSubmission.create({
            data: { mentorId: actor.id, groupId: actor.groupId, submissionDate: date, status: 'draft' },
          });
      await saveDailyResponses(submission.id, body.responses, false);
      const saved = await prisma.mentorDashboardSubmission.findUnique({
        where: { id: submission.id },
        include: { responses: true },
      });
      res.json({ submission: saved });
    } catch (err) {
      next(err);
    }
  },
);

mentorRouter.post(
  '/dashboard/submit',
  requireAuth,
  requireStaff,
  validateBody(dailyDraftSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = await requireMentorGroup(req);
      if (actor.role !== 'mentor') throw new AppError(403, 'Forbidden');
      const body = req.body as z.infer<typeof dailyDraftSchema>;
      const ymd = body.date ? calendarYmd(body.date) : istYmd();
      if (ymd !== istYmd()) {
        throw new AppError(400, 'You can only submit today’s daily dashboard');
      }
      const date = istDateOnly(ymd);
      const existing = await prisma.mentorDashboardSubmission.findUnique({
        where: { groupId_submissionDate: { groupId: actor.groupId, submissionDate: date } },
      });
      if (existing?.status === 'submitted') {
        throw new AppError(403, 'Today’s dashboard is locked');
      }
      const submission = existing
        ? existing
        : await prisma.mentorDashboardSubmission.create({
            data: { mentorId: actor.id, groupId: actor.groupId, submissionDate: date, status: 'draft' },
          });
      await saveDailyResponses(submission.id, body.responses, true);
      const submitted = await prisma.mentorDashboardSubmission.update({
        where: { id: submission.id },
        data: { status: 'submitted', submittedAt: new Date(), reopenedAt: null, reopenedBy: null },
        include: { responses: true },
      });
      await writeAudit({
        actorId: actor.id,
        actorRole: 'mentor',
        action: 'daily.submit',
        entityType: 'MentorDashboardSubmission',
        entityId: submitted.id,
        metadata: { date: ymd, groupId: actor.groupId },
      });
      res.json({ submission: submitted });
    } catch (err) {
      next(err);
    }
  },
);

const fieldSchema = z.object({
  label: z.string().trim().min(1).max(160),
  type: z.enum(['text', 'rating', 'number', 'dropdown']),
  required: z.boolean().optional(),
  options: z.array(z.string().trim().min(1).max(80)).optional().nullable(),
  orderIndex: z.number().int().min(0).optional(),
  active: z.boolean().optional(),
});

mentorRouter.get('/admin/fields', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const fields = await prisma.mentorDashboardField.findMany({ orderBy: { orderIndex: 'asc' } });
    res.json({ fields: fields.map(serializeField) });
  } catch (err) {
    next(err);
  }
});

mentorRouter.post(
  '/admin/fields',
  requireAuth,
  requireAdmin,
  validateBody(fieldSchema),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof fieldSchema>;
      const last = await prisma.mentorDashboardField.aggregate({ _max: { orderIndex: true } });
      const field = await prisma.mentorDashboardField.create({
        data: {
          label: body.label,
          type: body.type,
          required: body.required ?? true,
          options: body.options ?? undefined,
          orderIndex: body.orderIndex ?? (last._max.orderIndex ?? -1) + 1,
          active: body.active ?? true,
        },
      });
      res.status(201).json({ field: serializeField(field) });
    } catch (err) {
      next(err);
    }
  },
);

mentorRouter.patch(
  '/admin/fields/:id',
  requireAuth,
  requireAdmin,
  validateBody(fieldSchema.partial()),
  async (req, res, next) => {
    try {
      const existing = await prisma.mentorDashboardField.findUnique({ where: { id: req.params.id } });
      if (!existing) throw new AppError(404, 'Field not found');
      const body = req.body as z.infer<typeof fieldSchema>;
      const field = await prisma.mentorDashboardField.update({
        where: { id: existing.id },
        data: {
          ...(body.label != null ? { label: body.label } : {}),
          ...(body.type != null ? { type: body.type } : {}),
          ...(body.required != null ? { required: body.required } : {}),
          ...(body.options !== undefined ? { options: body.options ?? Prisma.JsonNull } : {}),
          ...(body.orderIndex != null ? { orderIndex: body.orderIndex } : {}),
          ...(body.active != null ? { active: body.active } : {}),
        },
      });
      res.json({ field: serializeField(field) });
    } catch (err) {
      next(err);
    }
  },
);

mentorRouter.get('/admin/submissions', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const groupId = typeof req.query.groupId === 'string' ? req.query.groupId : undefined;
    const rows = await prisma.mentorDashboardSubmission.findMany({
      where: groupId ? { groupId } : undefined,
      include: {
        group: { select: { id: true, name: true, code: true } },
        mentor: { select: { id: true, name: true, email: true } },
        responses: { include: { field: true } },
      },
      orderBy: [{ submissionDate: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
    res.json({
      submissions: rows.map((s) => ({
        id: s.id,
        date: calendarYmd(s.submissionDate),
        status: s.status,
        submittedAt: s.submittedAt,
        group: s.group,
        mentor: s.mentor,
        responses: s.responses.map((r) => ({
          fieldId: r.fieldId,
          label: r.field.label,
          type: r.field.type,
          value: r.value,
        })),
      })),
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.post('/admin/submissions/:id/reopen', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.mentorDashboardSubmission.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError(404, 'Submission not found');
    const updated = await prisma.mentorDashboardSubmission.update({
      where: { id: existing.id },
      data: { status: 'draft', reopenedAt: new Date(), reopenedBy: req.auth!.sub },
    });
    await writeAudit({
      actorId: req.auth!.sub,
      actorRole: 'admin',
      action: 'daily.reopen',
      entityType: 'MentorDashboardSubmission',
      entityId: updated.id,
    });
    res.json({ submission: updated });
  } catch (err) {
    next(err);
  }
});
