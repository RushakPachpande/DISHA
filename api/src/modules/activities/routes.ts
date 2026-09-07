import { Router } from 'express';
import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import multer from 'multer';
import { z } from 'zod';
import { ActivityStatus, ActivityType, Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import {
  excelOrCsvRejectedMessage,
  fileRequiredMessage,
  formatImportIssue,
  noWorksheetMessage,
} from '../../lib/user-facing-error.js';
import { scheduleDailyScoreRefresh } from '../../lib/daily-score-engine.js';
import { validateBody } from '../../middleware/validate.js';
import {
  assertMarksInRange,
  assertScoreTypeMatch,
  detectDuplicateIdentifiers,
  normalizeGroupCode,
  parseMarksValue,
  type ImportErrorRow,
  type ImportValidRow,
} from '../../lib/activity-scores.js';
import { AuthedRequest, requireAdmin, requireAuth } from '../../middleware/auth.js';
import { sendTabularExport } from '../../lib/tabular-export.js';
import { invalidateOverallIndividualCache } from '../../lib/leaderboard.js';
import { normalizeEmail } from '../../lib/normalize.js';
import { istDisplayDate, calendarYmd, istDateOnly } from '../../lib/ist-date.js';
import { writeAudit } from '../../lib/audit.js';
import {
  confirmAdminPasswordSchema,
  verifyActingAdminPassword,
} from '../../lib/verify-admin-password.js';
import { realActiveStudentWhere } from '../../lib/real-student.js';
import {
  activityHasGroup,
  activityHasIndividual,
  groupMax,
  individualMax,
  resolveActivityCaps,
} from '../../lib/activity-caps.js';
import {
  contentWhere,
  groupWhere,
  requireProgramScope,
  scopeQuery,
  studentWhere,
  type ProgramScope,
  type ScopedRequest,
} from '../../lib/program-scope.js';
import { emitInvalidate } from '../../socket/emitter.js';

const createSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).optional().nullable(),
    type: z.enum(['individual', 'group', 'both']),
    maxMarks: z.number().int().positive().optional(),
    maxIndividualMarks: z.number().int().positive().optional().nullable(),
    maxGroupMarks: z.number().int().positive().optional().nullable(),
    activityDate: z.string().min(8),
    status: z.enum(['draft', 'active', 'completed']).optional(),
    countsForLeaderboard: z.boolean().optional(),
    visibleToStudents: z.boolean().optional(),
    groupIds: z.array(z.string().uuid()).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'individual' || value.type === 'both') {
      if (value.maxIndividualMarks == null && value.maxMarks == null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Maximum individual marks are required',
          path: ['maxIndividualMarks'],
        });
      }
    }
    if (value.type === 'group' || value.type === 'both') {
      if (value.maxGroupMarks == null && value.maxMarks == null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Maximum group marks are required',
          path: ['maxGroupMarks'],
        });
      }
    }
  });

const updateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(2000).optional().nullable(),
  type: z.enum(['individual', 'group', 'both']).optional(),
  maxMarks: z.number().int().positive().optional(),
  maxIndividualMarks: z.number().int().positive().optional().nullable(),
  maxGroupMarks: z.number().int().positive().optional().nullable(),
  activityDate: z.string().min(8).optional(),
  status: z.enum(['draft', 'active', 'completed']).optional(),
  countsForLeaderboard: z.boolean().optional(),
  visibleToStudents: z.boolean().optional(),
  groupIds: z.array(z.string().uuid()).optional(),
});

const scoreSchema = z.object({
  marks: z.number().int(),
  remarks: z.string().trim().max(500).optional().nullable(),
});

const commitRowSchema = z.object({
  entityId: z.string().uuid(),
  marks: z.number().int(),
  remarks: z.string().trim().max(500).optional().nullable(),
});

const commitSchema = z.object({
  rows: z.array(commitRowSchema).min(1),
});

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const name = file.originalname.toLowerCase();
    if (
      name.endsWith('.xlsx') ||
      name.endsWith('.csv') ||
      file.mimetype === 'text/csv' ||
      file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      file.mimetype === 'application/vnd.ms-excel'
    ) {
      cb(null, true);
      return;
    }
    cb(new AppError(400, excelOrCsvRejectedMessage(file.originalname)));
  },
});

export const activitiesRouter = Router();

function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value).trim();
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && 'text' in value && typeof value.text === 'string') {
    return value.text.trim();
  }
  if (typeof value === 'object' && 'result' in value) {
    return cellText(value.result as ExcelJS.CellValue);
  }
  return String(value).trim();
}

function headerKey(raw: string) {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

async function loadActivity(id: string, scope: ProgramScope) {
  const activity = await prisma.activity.findFirst({
    where: { id, ...contentWhere(scope) },
    include: {
      _count: { select: { individualScores: true, groupScores: true } },
      applicableGroups: true,
    },
  });
  if (!activity) throw new AppError(404, 'Activity not found');
  return activity;
}

function scoreCount(activity: {
  type: ActivityType;
  _count: { individualScores: number; groupScores: number };
}) {
  if (activity.type === 'both') {
    return activity._count.individualScores + activity._count.groupScores;
  }
  return activityHasIndividual(activity.type)
    ? activity._count.individualScores
    : activity._count.groupScores;
}

function serializeActivity(activity: {
  id: string;
  name: string;
  description: string | null;
  type: ActivityType;
  maxMarks: number;
  maxIndividualMarks: number | null;
  maxGroupMarks: number | null;
  activityDate: Date;
  status: ActivityStatus;
  countsForLeaderboard: boolean;
  visibleToStudents: boolean;
  createdAt: Date;
  updatedAt: Date;
  _count?: { individualScores: number; groupScores: number };
  applicableGroups?: { groupId: string }[];
}) {
  const scored = activity._count
    ? scoreCount({ type: activity.type, _count: activity._count })
    : undefined;
  return {
    id: activity.id,
    name: activity.name,
    description: activity.description,
    type: activity.type,
    maxMarks: activity.maxMarks,
    maxIndividualMarks: activity.maxIndividualMarks,
    maxGroupMarks: activity.maxGroupMarks,
    activityDate: calendarYmd(activity.activityDate),
    status: activity.status,
    countsForLeaderboard: activity.countsForLeaderboard,
    visibleToStudents: activity.visibleToStudents,
    groupIds: activity.applicableGroups?.map((g) => g.groupId) ?? [],
    createdAt: activity.createdAt,
    updatedAt: activity.updatedAt,
    ...(scored != null ? { scoreCount: scored, _count: activity._count } : {}),
  };
}

activitiesRouter.get(
  '/',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const q = String(req.query.q ?? '').trim();
      const type = String(req.query.type ?? '').trim();
      const status = String(req.query.status ?? '').trim();
      const where: Prisma.ActivityWhereInput = { ...contentWhere(scope) };
      if (q) {
        where.OR = [
          { name: { contains: q, mode: 'insensitive' } },
          { description: { contains: q, mode: 'insensitive' } },
        ];
      }
      if (type === 'individual' || type === 'group' || type === 'both') where.type = type;
      if (status === 'draft' || status === 'active' || status === 'completed')
        where.status = status;

      const activities = await prisma.activity.findMany({
        where,
        include: {
          _count: { select: { individualScores: true, groupScores: true } },
          applicableGroups: true,
        },
        orderBy: [{ activityDate: 'desc' }, { createdAt: 'desc' }],
      });
      res.json({ activities: activities.map(serializeActivity) });
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.post(
  '/',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(createSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const body = req.body as z.infer<typeof createSchema>;
      let caps;
      try {
        caps = resolveActivityCaps({
          type: body.type,
          maxMarks: body.maxMarks,
          maxIndividualMarks: body.maxIndividualMarks,
          maxGroupMarks: body.maxGroupMarks,
        });
      } catch (err) {
        throw new AppError(400, err instanceof Error ? err.message : 'Invalid marks');
      }
      const created = await prisma.activity.create({
        data: {
          courseId: scope.courseId,
          name: body.name,
          description: body.description || null,
          type: body.type,
          maxMarks: caps.maxMarks,
          maxIndividualMarks: caps.maxIndividualMarks,
          maxGroupMarks: caps.maxGroupMarks,
          activityDate: istDateOnly(calendarYmd(body.activityDate)),
          status: body.status ?? 'draft',
          countsForLeaderboard: body.countsForLeaderboard ?? true,
          visibleToStudents: body.visibleToStudents ?? true,
          ...(body.groupIds?.length
            ? { applicableGroups: { create: body.groupIds.map((groupId) => ({ groupId })) } }
            : {}),
        },
        include: {
          _count: { select: { individualScores: true, groupScores: true } },
          applicableGroups: true,
        },
      });
      emitInvalidate(
        { courseId: scope.courseId },
        { tags: ['activities', 'dashboard'], courseId: scope.courseId, ids: [created.id] },
      );
      res.status(201).json({ activity: serializeActivity(created) });
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.get(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const activity = await loadActivity(req.params.id, scope);
      const courseId = activity.courseId ?? scope.courseId;
      if (!courseId) {
        throw new AppError(500, 'Activity is missing a course assignment');
      }
      const programScope = { collegeId: scope.collegeId, courseId };
      const scopedStudents = { ...realActiveStudentWhere, ...studentWhere(programScope) };
      const applicableGroupIds = activity.applicableGroups.map((row) => row.groupId);
      const scopedGroups = {
        active: true as const,
        courseId,
        ...(applicableGroupIds.length > 0 ? { id: { in: applicableGroupIds } } : {}),
      };
      let eligibleCount = 0;
      if (activityHasIndividual(activity.type) && activityHasGroup(activity.type)) {
        const [students, groups] = await Promise.all([
          prisma.student.count({ where: scopedStudents }),
          prisma.group.count({ where: scopedGroups }),
        ]);
        eligibleCount = students + groups;
      } else if (activityHasIndividual(activity.type)) {
        eligibleCount = await prisma.student.count({ where: scopedStudents });
      } else {
        eligibleCount = await prisma.group.count({ where: scopedGroups });
      }
      res.json({
        activity: serializeActivity(activity),
        eligibleCount,
        scoredCount: scoreCount(activity),
      });
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.put(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(updateSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const existing = await loadActivity(req.params.id, scopeQuery(req));
      const body = req.body as z.infer<typeof updateSchema>;
      const hasScores = scoreCount(existing) > 0;

      if (body.type != null && body.type !== existing.type) {
        if (hasScores) {
          throw new AppError(
            400,
            'Cannot change activity type while scores exist. Clear scores first.',
          );
        }
      }

      if (body.maxMarks != null && body.maxMarks < existing.maxMarks) {
        if (existing.type === 'individual') {
          const over = await prisma.individualActivityScore.findFirst({
            where: { activityId: existing.id, marks: { gt: body.maxMarks } },
          });
          if (over) {
            throw new AppError(
              400,
              `Cannot lower maximum marks: at least one score (${over.marks}) exceeds ${body.maxMarks}`,
            );
          }
        } else {
          const over = await prisma.groupActivityScore.findFirst({
            where: { activityId: existing.id, marks: { gt: body.maxMarks } },
          });
          if (over) {
            throw new AppError(
              400,
              `Cannot lower maximum marks: at least one score (${over.marks}) exceeds ${body.maxMarks}`,
            );
          }
        }
      }

      const nextType = body.type ?? existing.type;
      let capsPatch: {
        maxMarks?: number;
        maxIndividualMarks?: number | null;
        maxGroupMarks?: number | null;
      } = {};
      if (
        body.type != null ||
        body.maxMarks != null ||
        body.maxIndividualMarks !== undefined ||
        body.maxGroupMarks !== undefined
      ) {
        try {
          capsPatch = resolveActivityCaps({
            type: nextType,
            maxMarks: body.maxMarks ?? existing.maxMarks,
            maxIndividualMarks:
              body.maxIndividualMarks !== undefined
                ? body.maxIndividualMarks
                : existing.maxIndividualMarks,
            maxGroupMarks:
              body.maxGroupMarks !== undefined ? body.maxGroupMarks : existing.maxGroupMarks,
          });
        } catch (err) {
          throw new AppError(400, err instanceof Error ? err.message : 'Invalid marks');
        }
      }

      const updated = await prisma.activity.update({
        where: { id: existing.id },
        data: {
          ...(body.name != null ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description || null } : {}),
          ...(body.type != null ? { type: body.type } : {}),
          ...capsPatch,
          ...(body.activityDate != null
            ? { activityDate: istDateOnly(calendarYmd(body.activityDate)) }
            : {}),
          ...(body.status != null ? { status: body.status } : {}),
          ...(body.countsForLeaderboard != null
            ? { countsForLeaderboard: body.countsForLeaderboard }
            : {}),
          ...(body.visibleToStudents != null ? { visibleToStudents: body.visibleToStudents } : {}),
          ...(body.groupIds
            ? {
                applicableGroups: {
                  deleteMany: {},
                  create: body.groupIds.map((groupId: string) => ({ groupId })),
                },
              }
            : {}),
        },
        include: {
          _count: { select: { individualScores: true, groupScores: true } },
          applicableGroups: true,
        },
      });
      emitInvalidate(
        { courseId: scopeQuery(req).courseId },
        {
          tags: ['activities', 'dashboard', 'leaderboards'],
          courseId: scopeQuery(req).courseId,
          ids: [updated.id],
        },
      );
      res.json({ activity: serializeActivity(updated) });
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.delete(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(confirmAdminPasswordSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Activity id is required');
      await verifyActingAdminPassword(req.auth!.sub, req.body.password as string);
      const existing = await loadActivity(id, scopeQuery(req));
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'activity.delete',
        entityType: 'Activity',
        entityId: existing.id,
        metadata: {
          name: existing.name,
          type: existing.type,
          status: existing.status,
          scoreCount: scoreCount(existing),
        },
      });
      await prisma.activity.delete({ where: { id: existing.id } });
      invalidateOverallIndividualCache(scopeQuery(req).courseId);
      emitInvalidate(
        { courseId: scopeQuery(req).courseId },
        {
          tags: ['activities', 'dashboard', 'leaderboards'],
          courseId: scopeQuery(req).courseId,
          ids: [existing.id],
        },
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.get(
  '/:id/scores',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const activity = await loadActivity(req.params.id, scope);
      // Prefer the activity's own course so scores never leak across programs,
      // even if the request scope and activity ever diverge.
      const courseId = activity.courseId ?? scope.courseId;
      if (!courseId) {
        throw new AppError(500, 'Activity is missing a course assignment');
      }
      const programScope = { collegeId: scope.collegeId, courseId };
      const scopedStudents = { ...realActiveStudentWhere, ...studentWhere(programScope) };
      const applicableGroupIds = activity.applicableGroups.map((row) => row.groupId);
      const scopedGroups = {
        active: true as const,
        courseId,
        ...(applicableGroupIds.length > 0 ? { id: { in: applicableGroupIds } } : {}),
      };
      const q = String(req.query.q ?? '')
        .trim()
        .toLowerCase();
      const scoredFilter = String(req.query.scored ?? 'all');

      if (activityHasIndividual(activity.type) && !activityHasGroup(activity.type)) {
        const students = await prisma.student.findMany({
          where: scopedStudents,
          include: {
            group: { select: { id: true, code: true, name: true } },
            individualActivityScores: {
              where: { activityId: activity.id },
              take: 1,
            },
          },
          orderBy: [{ fullName: 'asc' }, { email: 'asc' }],
        });
        let rows = students.map((s) => {
          const score = s.individualActivityScores[0] ?? null;
          return {
            entityId: s.id,
            identifier: s.email,
            displayName: s.fullName?.trim() || s.email,
            groupCode: s.group?.code ?? null,
            groupName: s.group?.name ?? null,
            marks: score?.marks ?? null,
            remarks: score?.remarks ?? null,
            scored: Boolean(score),
            scoreId: score?.id ?? null,
          };
        });
        if (q) {
          rows = rows.filter(
            (r) =>
              r.displayName.toLowerCase().includes(q) ||
              r.identifier.toLowerCase().includes(q) ||
              (r.groupCode?.toLowerCase().includes(q) ?? false) ||
              (r.groupName?.toLowerCase().includes(q) ?? false),
          );
        }
        if (scoredFilter === 'scored') rows = rows.filter((r) => r.scored);
        if (scoredFilter === 'unscored') rows = rows.filter((r) => !r.scored);
        res.json({
          type: activity.type,
          maxMarks: individualMax(activity),
          maxIndividualMarks: individualMax(activity),
          rows,
        });
        return;
      }

      const groups = await prisma.group.findMany({
        where: scopedGroups,
        include: {
          _count: { select: { students: { where: scopedStudents } } },
          groupActivityScores: { where: { activityId: activity.id }, take: 1 },
        },
        orderBy: { code: 'asc' },
      });
      let rows = groups.map((g) => {
        const score = g.groupActivityScores[0] ?? null;
        return {
          entityId: g.id,
          identifier: g.code,
          displayName: g.name,
          memberCount: g._count.students,
          marks: score?.marks ?? null,
          remarks: score?.remarks ?? null,
          scored: Boolean(score),
          scoreId: score?.id ?? null,
        };
      });
      if (q) {
        rows = rows.filter(
          (r) => r.displayName.toLowerCase().includes(q) || r.identifier.toLowerCase().includes(q),
        );
      }
      if (scoredFilter === 'scored') rows = rows.filter((r) => r.scored);
      if (scoredFilter === 'unscored') rows = rows.filter((r) => !r.scored);

      if (activity.type === 'both') {
        const students = await prisma.student.findMany({
          where: scopedStudents,
          include: {
            group: { select: { id: true, code: true, name: true } },
            individualActivityScores: { where: { activityId: activity.id }, take: 1 },
          },
          orderBy: [{ fullName: 'asc' }, { email: 'asc' }],
        });
        let individualRows = students.map((s) => {
          const score = s.individualActivityScores[0] ?? null;
          return {
            entityId: s.id,
            identifier: s.email,
            displayName: s.fullName?.trim() || s.email,
            groupCode: s.group?.code ?? null,
            groupName: s.group?.name ?? null,
            marks: score?.marks ?? null,
            remarks: score?.remarks ?? null,
            scored: Boolean(score),
            scoreId: score?.id ?? null,
          };
        });
        if (q) {
          individualRows = individualRows.filter(
            (r) =>
              r.displayName.toLowerCase().includes(q) ||
              r.identifier.toLowerCase().includes(q) ||
              (r.groupCode?.toLowerCase().includes(q) ?? false) ||
              (r.groupName?.toLowerCase().includes(q) ?? false),
          );
        }
        res.json({
          type: 'both',
          maxMarks: individualMax(activity),
          maxIndividualMarks: individualMax(activity),
          maxGroupMarks: groupMax(activity),
          rows: individualRows,
          groupRows: rows,
        });
        return;
      }

      res.json({
        type: 'group',
        maxMarks: groupMax(activity),
        maxGroupMarks: groupMax(activity),
        rows,
      });
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.put(
  '/:id/scores/:entityId',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(scoreSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const activity = await loadActivity(req.params.id, scope);
      const body = req.body as z.infer<typeof scoreSchema>;
      const remarks = body.remarks?.trim() || null;
      const target = String(req.query.target ?? '');

      const student =
        activityHasIndividual(activity.type) && target !== 'group'
          ? await prisma.student.findFirst({
              where: {
                id: req.params.entityId,
                ...realActiveStudentWhere,
                ...studentWhere({
                  collegeId: scope.collegeId,
                  courseId: activity.courseId ?? scope.courseId,
                }),
              },
            })
          : null;
      if (student) {
        assertScoreTypeMatch(activity.type, 'individual');
        assertMarksInRange(body.marks, individualMax(activity));
        const score = await prisma.individualActivityScore.upsert({
          where: {
            activityId_studentId: { activityId: activity.id, studentId: student.id },
          },
          create: {
            activityId: activity.id,
            studentId: student.id,
            marks: body.marks,
            remarks,
          },
          update: { marks: body.marks, remarks },
        });
        await writeAudit({
          actorId: req.auth!.sub,
          actorRole: req.auth!.role,
          action: 'activity.score.correct',
          entityType: 'IndividualActivityScore',
          entityId: score.id,
          metadata: { activityId: activity.id, studentId: student.id, marks: body.marks },
        });
        invalidateOverallIndividualCache(scope.courseId);
        scheduleDailyScoreRefresh(activity.activityDate, scope.courseId);
        emitInvalidate(
          { courseId: scope.courseId, userId: student.id },
          {
            tags: ['activities', 'dashboard', 'leaderboards'],
            courseId: scope.courseId,
            ids: [activity.id, student.id],
          },
        );
        res.json({ score });
        return;
      }

      assertScoreTypeMatch(activity.type, 'group');
      assertMarksInRange(body.marks, groupMax(activity));
      const groupCourseId = activity.courseId ?? scope.courseId;
      const group = await prisma.group.findFirst({
        where: {
          id: req.params.entityId,
          active: true,
          ...(groupCourseId ? { courseId: groupCourseId } : groupWhere(scope)),
        },
      });
      if (!group) throw new AppError(404, 'Student or group not found');
      const score = await prisma.groupActivityScore.upsert({
        where: {
          activityId_groupId: { activityId: activity.id, groupId: group.id },
        },
        create: {
          activityId: activity.id,
          groupId: group.id,
          marks: body.marks,
          remarks,
        },
        update: { marks: body.marks, remarks },
      });
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: req.auth!.role,
        action: 'activity.score.correct',
        entityType: 'GroupActivityScore',
        entityId: score.id,
        metadata: { activityId: activity.id, groupId: group.id, marks: body.marks },
      });
      invalidateOverallIndividualCache(scope.courseId);
      scheduleDailyScoreRefresh(activity.activityDate, scope.courseId);
      emitInvalidate(
        { courseId: scope.courseId },
        {
          tags: ['activities', 'dashboard', 'leaderboards'],
          courseId: scope.courseId,
          ids: [activity.id, group.id],
        },
      );
      res.json({ score });
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.delete(
  '/:id/scores/:entityId',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const activity = await loadActivity(req.params.id, scopeQuery(req));
      if (activityHasIndividual(activity.type)) {
        await prisma.individualActivityScore.deleteMany({
          where: { activityId: activity.id, studentId: req.params.entityId },
        });
      }
      if (activityHasGroup(activity.type)) {
        await prisma.groupActivityScore.deleteMany({
          where: { activityId: activity.id, groupId: req.params.entityId },
        });
      }
      invalidateOverallIndividualCache(scopeQuery(req).courseId);
      scheduleDailyScoreRefresh(activity.activityDate, scopeQuery(req).courseId);
      emitInvalidate(
        { courseId: scopeQuery(req).courseId },
        {
          tags: ['activities', 'dashboard', 'leaderboards'],
          courseId: scopeQuery(req).courseId,
          ids: [activity.id, req.params.entityId],
        },
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

type ParsedImportRaw = {
  row: number;
  identifier: string;
  marksRaw: unknown;
  remarks: string | null;
};

async function parseScoreImportFile(
  file: Express.Multer.File,
  type: ActivityType,
): Promise<ParsedImportRaw[]> {
  const workbook = new ExcelJS.Workbook();
  const name = file.originalname.toLowerCase();
  const buffer = Buffer.from(file.buffer);
  if (name.endsWith('.csv') || file.mimetype === 'text/csv') {
    await workbook.csv.read(Readable.from(buffer));
  } else {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new AppError(400, noWorksheetMessage());

  const headers: string[] = [];
  sheet.getRow(1).eachCell((cell, col) => {
    headers[col] = headerKey(cellText(cell.value));
  });

  const idKeys =
    type === 'individual' ? new Set(['studentemail', 'email']) : new Set(['groupcode', 'code']);
  const marksKeys = new Set(['marks', 'mark', 'score']);
  const remarksKeys = new Set(['remarks', 'remark', 'notes', 'note']);

  const rows: ParsedImportRaw[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    let identifier = '';
    let marksRaw: unknown = '';
    let remarks: string | null = null;
    let any = false;
    row.eachCell((cell, col) => {
      const key = headers[col] ?? '';
      const text = cellText(cell.value);
      if (!text && cell.value == null) return;
      any = true;
      if (idKeys.has(key)) identifier = text;
      else if (marksKeys.has(key)) marksRaw = text || cell.value;
      else if (remarksKeys.has(key)) remarks = text || null;
    });
    if (!any) return;
    rows.push({
      row: rowNumber,
      identifier:
        type === 'individual' ? normalizeEmail(identifier) : normalizeGroupCode(identifier),
      marksRaw,
      remarks,
    });
  });
  return rows;
}

async function validateImportRows(
  activity: Awaited<ReturnType<typeof loadActivity>>,
  parsed: ParsedImportRaw[],
  scope: ProgramScope,
): Promise<{ valid: ImportValidRow[]; errors: ImportErrorRow[] }> {
  const errors: ImportErrorRow[] = [];
  const dupErrors = detectDuplicateIdentifiers(
    parsed.map((p) => ({ row: p.row, identifier: p.identifier })),
    activity.type === 'individual' ? 'student' : 'group code',
  );
  const dupRows = new Set(dupErrors.map((e) => e.row));
  errors.push(...dupErrors);

  const valid: ImportValidRow[] = [];
  const courseId = activity.courseId ?? scope.courseId;
  const programScope = { collegeId: scope.collegeId, courseId };

  if (activity.type === 'individual') {
    const emails = [...new Set(parsed.map((p) => p.identifier).filter(Boolean))];
    const students = await prisma.student.findMany({
      where: { email: { in: emails }, ...realActiveStudentWhere, ...studentWhere(programScope) },
      select: { id: true, email: true, fullName: true },
    });
    const byEmail = new Map(students.map((s) => [normalizeEmail(s.email), s]));

    for (const p of parsed) {
      if (dupRows.has(p.row)) continue;
      if (!p.identifier) {
        errors.push({
          row: p.row,
          identifier: '',
          message: formatImportIssue({
            sheetRow: p.row,
            column: 'Email',
            problem: 'student email is missing',
            expected: 'Enter the student’s login email',
            example: 'student@example.com',
          }),
        });
        continue;
      }
      const student = byEmail.get(p.identifier);
      if (!student) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: formatImportIssue({
            sheetRow: p.row,
            column: 'Email',
            value: p.identifier,
            problem: 'no active student matches this email in the current program',
            expected: 'Use the exact registration email from Students',
          }),
        });
        continue;
      }
      const marks = parseMarksValue(p.marksRaw);
      if (marks == null || Number.isNaN(marks)) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: formatImportIssue({
            sheetRow: p.row,
            column: 'Marks',
            value: String(p.marksRaw ?? ''),
            problem: 'must be a number',
            expected: `A whole number from 0 to ${activity.maxMarks}`,
          }),
        });
        continue;
      }
      if (!Number.isInteger(marks) || marks < 0) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: formatImportIssue({
            sheetRow: p.row,
            column: 'Marks',
            value: String(marks),
            problem: 'must be a non-negative whole number',
            expected: `An integer from 0 to ${activity.maxMarks}`,
          }),
        });
        continue;
      }
      if (marks > activity.maxMarks) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: formatImportIssue({
            sheetRow: p.row,
            column: 'Marks',
            value: String(marks),
            problem: `exceeds the activity maximum of ${activity.maxMarks}`,
            expected: `Enter a value from 0 to ${activity.maxMarks}`,
          }),
        });
        continue;
      }
      valid.push({
        entityId: student.id,
        identifier: student.email,
        displayName: student.fullName?.trim() || student.email,
        marks,
        remarks: p.remarks,
      });
    }
  } else {
    const codes = [...new Set(parsed.map((p) => p.identifier).filter(Boolean))];
    const groups = await prisma.group.findMany({
      where: {
        code: { in: codes, mode: 'insensitive' },
        active: true,
        courseId,
      },
      select: { id: true, code: true, name: true },
    });
    const byCode = new Map(groups.map((g) => [normalizeGroupCode(g.code), g]));

    for (const p of parsed) {
      if (dupRows.has(p.row)) continue;
      if (!p.identifier) {
        errors.push({
          row: p.row,
          identifier: '',
          message: formatImportIssue({
            sheetRow: p.row,
            column: 'Group code',
            problem: 'group code is missing',
            expected: 'Enter the group code exactly as in Groups',
          }),
        });
        continue;
      }
      const group = byCode.get(p.identifier);
      if (!group) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: formatImportIssue({
            sheetRow: p.row,
            column: 'Group code',
            value: p.identifier,
            problem: 'no active group matches this code in the current program',
            expected: 'Use an existing group code from Groups',
          }),
        });
        continue;
      }
      const marks = parseMarksValue(p.marksRaw);
      if (marks == null || Number.isNaN(marks)) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: formatImportIssue({
            sheetRow: p.row,
            column: 'Marks',
            value: String(p.marksRaw ?? ''),
            problem: 'must be a number',
            expected: `A whole number from 0 to ${activity.maxMarks}`,
          }),
        });
        continue;
      }
      if (!Number.isInteger(marks) || marks < 0) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: formatImportIssue({
            sheetRow: p.row,
            column: 'Marks',
            value: String(marks),
            problem: 'must be a non-negative whole number',
            expected: `An integer from 0 to ${activity.maxMarks}`,
          }),
        });
        continue;
      }
      if (marks > activity.maxMarks) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: formatImportIssue({
            sheetRow: p.row,
            column: 'Marks',
            value: String(marks),
            problem: `exceeds the activity maximum of ${activity.maxMarks}`,
            expected: `Enter a value from 0 to ${activity.maxMarks}`,
          }),
        });
        continue;
      }
      valid.push({
        entityId: group.id,
        identifier: group.code,
        displayName: group.name,
        marks,
        remarks: p.remarks,
      });
    }
  }

  return { valid, errors };
}

async function writeTemplate(
  activity: Awaited<ReturnType<typeof loadActivity>>,
  _format: 'xlsx' | 'csv',
  scope: ProgramScope,
) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Scores');
  const courseId = activity.courseId ?? scope.courseId;
  const programScope = { collegeId: scope.collegeId, courseId };

  if (activity.type === 'individual') {
    sheet.columns = [
      { header: 'Student Email', key: 'email', width: 32 },
      { header: 'Student Name', key: 'name', width: 28 },
      { header: 'Group Code', key: 'group', width: 14 },
      { header: 'Marks', key: 'marks', width: 10 },
      { header: 'Remarks', key: 'remarks', width: 28 },
    ];
    const students = await prisma.student.findMany({
      where: { ...realActiveStudentWhere, ...studentWhere(programScope) },
      include: { group: { select: { code: true } } },
      orderBy: [{ fullName: 'asc' }, { email: 'asc' }],
    });
    for (const s of students) {
      sheet.addRow({
        email: s.email,
        name: s.fullName ?? '',
        group: s.group?.code ?? '',
        marks: '',
        remarks: '',
      });
    }
  } else {
    sheet.columns = [
      { header: 'Group Code', key: 'code', width: 14 },
      { header: 'Group Name', key: 'name', width: 28 },
      { header: 'Marks', key: 'marks', width: 10 },
      { header: 'Remarks', key: 'remarks', width: 28 },
    ];
    const applicableGroupIds = activity.applicableGroups.map((row) => row.groupId);
    const groups = await prisma.group.findMany({
      where: {
        active: true,
        courseId,
        ...(applicableGroupIds.length > 0 ? { id: { in: applicableGroupIds } } : {}),
      },
      orderBy: { code: 'asc' },
    });
    for (const g of groups) {
      sheet.addRow({ code: g.code, name: g.name, marks: '', remarks: '' });
    }
  }
  sheet.getRow(1).font = { bold: true };
  return workbook;
}

activitiesRouter.get(
  '/:id/template.xlsx',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const activity = await loadActivity(req.params.id, scope);
      const workbook = await writeTemplate(activity, 'xlsx', scope);
      const safe = activity.name.replace(/[^\w.-]+/g, '_').slice(0, 40);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safe}-scores-template.xlsx"`);
      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.get(
  '/:id/template.csv',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const activity = await loadActivity(req.params.id, scope);
      const workbook = await writeTemplate(activity, 'csv', scope);
      const safe = activity.name.replace(/[^\w.-]+/g, '_').slice(0, 40);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safe}-scores-template.csv"`);
      await workbook.csv.write(res);
      res.end();
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.post(
  '/:id/import/validate',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  importUpload.single('file'),
  async (req: ScopedRequest, res, next) => {
    try {
      if (!req.file) throw new AppError(400, fileRequiredMessage('Excel or CSV'));
      const scope = scopeQuery(req);
      const activity = await loadActivity(req.params.id, scope);
      const parsed = await parseScoreImportFile(req.file, activity.type);
      if (parsed.length === 0) throw new AppError(400, 'No data rows found in the file');
      const { valid, errors } = await validateImportRows(activity, parsed, scope);
      res.json({
        activity: {
          id: activity.id,
          name: activity.name,
          type: activity.type,
          maxMarks: activity.maxMarks,
        },
        validCount: valid.length,
        errorCount: errors.length,
        valid,
        errors,
      });
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.post(
  '/:id/import/commit',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(commitSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const activity = await loadActivity(req.params.id, scope);
      const body = req.body as z.infer<typeof commitSchema>;
      const entityIds = body.rows.map((r) => r.entityId);
      if (new Set(entityIds).size !== entityIds.length) {
        throw new AppError(400, 'Duplicate entities in commit payload');
      }

      for (const row of body.rows) {
        assertMarksInRange(row.marks, activity.maxMarks);
      }

      let created = 0;
      let updated = 0;

      await prisma.$transaction(async (tx) => {
        if (activity.type === 'individual') {
          const students = await tx.student.findMany({
            where: {
              id: { in: entityIds },
              ...realActiveStudentWhere,
              ...studentWhere({
                collegeId: scope.collegeId,
                courseId: activity.courseId ?? scope.courseId,
              }),
            },
            select: { id: true },
          });
          if (students.length !== entityIds.length) {
            throw new AppError(400, 'One or more students are invalid or inactive');
          }
          const existing = await tx.individualActivityScore.findMany({
            where: { activityId: activity.id, studentId: { in: entityIds } },
            select: { studentId: true },
          });
          const existingSet = new Set(existing.map((e) => e.studentId));
          for (const row of body.rows) {
            const remarks = row.remarks?.trim() || null;
            await tx.individualActivityScore.upsert({
              where: {
                activityId_studentId: { activityId: activity.id, studentId: row.entityId },
              },
              create: {
                activityId: activity.id,
                studentId: row.entityId,
                marks: row.marks,
                remarks,
              },
              update: { marks: row.marks, remarks },
            });
            if (existingSet.has(row.entityId)) updated += 1;
            else created += 1;
          }
        } else {
          const groups = await tx.group.findMany({
            where: {
              id: { in: entityIds },
              active: true,
              courseId: activity.courseId ?? scope.courseId,
            },
            select: { id: true },
          });
          if (groups.length !== entityIds.length) {
            throw new AppError(400, 'One or more groups are invalid or inactive');
          }
          const existing = await tx.groupActivityScore.findMany({
            where: { activityId: activity.id, groupId: { in: entityIds } },
            select: { groupId: true },
          });
          const existingSet = new Set(existing.map((e) => e.groupId));
          for (const row of body.rows) {
            const remarks = row.remarks?.trim() || null;
            await tx.groupActivityScore.upsert({
              where: {
                activityId_groupId: { activityId: activity.id, groupId: row.entityId },
              },
              create: {
                activityId: activity.id,
                groupId: row.entityId,
                marks: row.marks,
                remarks,
              },
              update: { marks: row.marks, remarks },
            });
            if (existingSet.has(row.entityId)) updated += 1;
            else created += 1;
          }
        }
      });

      invalidateOverallIndividualCache(scopeQuery(req).courseId);
      scheduleDailyScoreRefresh(activity.activityDate, scope.courseId);
      emitInvalidate(
        { courseId: scope.courseId },
        {
          tags: ['activities', 'dashboard', 'leaderboards'],
          courseId: scope.courseId,
          ids: [activity.id],
        },
      );
      res.json({ created, updated, errors: 0 });
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.get(
  '/:id/export',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const activity = await loadActivity(req.params.id, scopeQuery(req));
      const format = String(req.query.format ?? 'xlsx');
      if (format !== 'xlsx' && format !== 'csv') {
        throw new AppError(400, 'Format must be xlsx or csv');
      }

      let rows: Record<string, unknown>[] = [];
      if (activity.type === 'individual') {
        const scores = await prisma.individualActivityScore.findMany({
          where: { activityId: activity.id },
          include: {
            student: { include: { group: { select: { code: true, name: true } } } },
          },
          orderBy: { marks: 'desc' },
        });
        rows = scores.map((s) => ({
          Activity: activity.name,
          Type: 'individual',
          Date: istDisplayDate(activity.activityDate),
          'Maximum Marks': activity.maxMarks,
          Student: s.student.fullName?.trim() || s.student.email,
          Email: s.student.email,
          'Group Code': s.student.group?.code ?? '',
          Marks: s.marks,
          Percentage: activity.maxMarks ? Math.round((s.marks / activity.maxMarks) * 1000) / 10 : 0,
          Remarks: s.remarks ?? '',
        }));
      } else {
        const scores = await prisma.groupActivityScore.findMany({
          where: { activityId: activity.id },
          include: { group: true },
          orderBy: { marks: 'desc' },
        });
        rows = scores.map((s) => ({
          Activity: activity.name,
          Type: 'group',
          Date: istDisplayDate(activity.activityDate),
          'Maximum Marks': activity.maxMarks,
          Group: s.group.name,
          'Group Code': s.group.code,
          Marks: s.marks,
          Percentage: activity.maxMarks ? Math.round((s.marks / activity.maxMarks) * 1000) / 10 : 0,
          Remarks: s.remarks ?? '',
        }));
      }

      const safe = activity.name.replace(/[^\w.-]+/g, '_').slice(0, 40);
      await sendTabularExport(res, rows, `${safe}-scores`, format);
    } catch (err) {
      next(err);
    }
  },
);
