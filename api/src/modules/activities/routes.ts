import { Router } from 'express';
import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import multer from 'multer';
import { z } from 'zod';
import { ActivityStatus, ActivityType, Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { requireAdmin, requireAuth } from '../../middleware/auth.js';
import { sendTabularExport } from '../../lib/tabular-export.js';
import { normalizeEmail } from '../../lib/normalize.js';
import { istDisplayDate, calendarYmd, istDateOnly } from '../../lib/ist-date.js';
import {
  assertMarksInRange,
  assertScoreTypeMatch,
  detectDuplicateIdentifiers,
  normalizeGroupCode,
  parseMarksValue,
  type ImportErrorRow,
  type ImportValidRow,
} from '../../lib/activity-scores.js';

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional().nullable(),
  type: z.enum(['individual', 'group']),
  maxMarks: z.number().int().positive(),
  activityDate: z.string().min(8),
  status: z.enum(['draft', 'active', 'completed']).optional(),
  countsForLeaderboard: z.boolean().optional(),
  visibleToStudents: z.boolean().optional(),
});

const updateSchema = createSchema.partial().omit({ type: true }).extend({
  type: z.enum(['individual', 'group']).optional(),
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
    cb(new Error('Only Excel or CSV files are allowed'));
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

async function loadActivity(id: string) {
  const activity = await prisma.activity.findUnique({
    where: { id },
    include: {
      _count: { select: { individualScores: true, groupScores: true } },
    },
  });
  if (!activity) throw new AppError(404, 'Activity not found');
  return activity;
}

function scoreCount(activity: {
  type: ActivityType;
  _count: { individualScores: number; groupScores: number };
}) {
  return activity.type === 'individual'
    ? activity._count.individualScores
    : activity._count.groupScores;
}

function serializeActivity(activity: {
  id: string;
  name: string;
  description: string | null;
  type: ActivityType;
  maxMarks: number;
  activityDate: Date;
  status: ActivityStatus;
  countsForLeaderboard: boolean;
  visibleToStudents: boolean;
  createdAt: Date;
  updatedAt: Date;
  _count?: { individualScores: number; groupScores: number };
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
    activityDate: calendarYmd(activity.activityDate),
    status: activity.status,
    countsForLeaderboard: activity.countsForLeaderboard,
    visibleToStudents: activity.visibleToStudents,
    createdAt: activity.createdAt,
    updatedAt: activity.updatedAt,
    ...(scored != null ? { scoreCount: scored, _count: activity._count } : {}),
  };
}

activitiesRouter.get('/', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const q = String(req.query.q ?? '').trim();
    const type = String(req.query.type ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const where: Prisma.ActivityWhereInput = {};
    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
      ];
    }
    if (type === 'individual' || type === 'group') where.type = type;
    if (status === 'draft' || status === 'active' || status === 'completed') where.status = status;

    const activities = await prisma.activity.findMany({
      where,
      include: { _count: { select: { individualScores: true, groupScores: true } } },
      orderBy: [{ activityDate: 'desc' }, { createdAt: 'desc' }],
    });
    res.json({ activities: activities.map(serializeActivity) });
  } catch (err) {
    next(err);
  }
});

activitiesRouter.post('/', requireAuth, requireAdmin, validateBody(createSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof createSchema>;
    const created = await prisma.activity.create({
      data: {
        name: body.name,
        description: body.description || null,
        type: body.type,
        maxMarks: body.maxMarks,
        activityDate: istDateOnly(calendarYmd(body.activityDate)),
        status: body.status ?? 'draft',
        countsForLeaderboard: body.countsForLeaderboard ?? true,
        visibleToStudents: body.visibleToStudents ?? true,
      },
      include: { _count: { select: { individualScores: true, groupScores: true } } },
    });
    res.status(201).json({ activity: serializeActivity(created) });
  } catch (err) {
    next(err);
  }
});

activitiesRouter.get('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const activity = await loadActivity(req.params.id);
    let eligibleCount = 0;
    if (activity.type === 'individual') {
      eligibleCount = await prisma.student.count({ where: { isActive: true } });
    } else {
      eligibleCount = await prisma.group.count({ where: { active: true } });
    }
    res.json({
      activity: serializeActivity(activity),
      eligibleCount,
      scoredCount: scoreCount(activity),
    });
  } catch (err) {
    next(err);
  }
});

activitiesRouter.put('/:id', requireAuth, requireAdmin, validateBody(updateSchema), async (req, res, next) => {
  try {
    const existing = await loadActivity(req.params.id);
    const body = req.body as z.infer<typeof updateSchema>;
    const hasScores = scoreCount(existing) > 0;

    if (body.type != null && body.type !== existing.type) {
      if (hasScores) {
        throw new AppError(400, 'Cannot change activity type while scores exist. Clear scores first.');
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

    const updated = await prisma.activity.update({
      where: { id: existing.id },
      data: {
        ...(body.name != null ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description || null } : {}),
        ...(body.type != null ? { type: body.type } : {}),
        ...(body.maxMarks != null ? { maxMarks: body.maxMarks } : {}),
        ...(body.activityDate != null ? { activityDate: istDateOnly(calendarYmd(body.activityDate)) } : {}),
        ...(body.status != null ? { status: body.status } : {}),
        ...(body.countsForLeaderboard != null
          ? { countsForLeaderboard: body.countsForLeaderboard }
          : {}),
        ...(body.visibleToStudents != null ? { visibleToStudents: body.visibleToStudents } : {}),
      },
      include: { _count: { select: { individualScores: true, groupScores: true } } },
    });
    res.json({ activity: serializeActivity(updated) });
  } catch (err) {
    next(err);
  }
});

activitiesRouter.delete('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const existing = await loadActivity(req.params.id);
    if (scoreCount(existing) > 0) {
      throw new AppError(
        409,
        'Activity has scores and cannot be deleted. Mark it completed instead to archive it.',
        'HAS_SCORES',
      );
    }
    await prisma.activity.delete({ where: { id: existing.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

activitiesRouter.get('/:id/scores', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const activity = await loadActivity(req.params.id);
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const scoredFilter = String(req.query.scored ?? 'all');

    if (activity.type === 'individual') {
      const students = await prisma.student.findMany({
        where: { isActive: true },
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
      res.json({ type: 'individual', maxMarks: activity.maxMarks, rows });
      return;
    }

    const groups = await prisma.group.findMany({
      where: { active: true },
      include: {
        _count: { select: { students: { where: { isActive: true } } } },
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
        (r) =>
          r.displayName.toLowerCase().includes(q) || r.identifier.toLowerCase().includes(q),
      );
    }
    if (scoredFilter === 'scored') rows = rows.filter((r) => r.scored);
    if (scoredFilter === 'unscored') rows = rows.filter((r) => !r.scored);
    res.json({ type: 'group', maxMarks: activity.maxMarks, rows });
  } catch (err) {
    next(err);
  }
});

activitiesRouter.put(
  '/:id/scores/:entityId',
  requireAuth,
  requireAdmin,
  validateBody(scoreSchema),
  async (req, res, next) => {
    try {
      const activity = await loadActivity(req.params.id);
      const body = req.body as z.infer<typeof scoreSchema>;
      assertMarksInRange(body.marks, activity.maxMarks);
      const remarks = body.remarks?.trim() || null;

      if (activity.type === 'individual') {
        assertScoreTypeMatch(activity.type, 'individual');
        const student = await prisma.student.findFirst({
          where: { id: req.params.entityId, isActive: true },
        });
        if (!student) throw new AppError(404, 'Student not found or inactive');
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
        res.json({ score });
        return;
      }

      assertScoreTypeMatch(activity.type, 'group');
      const group = await prisma.group.findFirst({
        where: { id: req.params.entityId, active: true },
      });
      if (!group) throw new AppError(404, 'Group not found or inactive');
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
      res.json({ score });
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.delete('/:id/scores/:entityId', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const activity = await loadActivity(req.params.id);
    if (activity.type === 'individual') {
      await prisma.individualActivityScore.deleteMany({
        where: { activityId: activity.id, studentId: req.params.entityId },
      });
    } else {
      await prisma.groupActivityScore.deleteMany({
        where: { activityId: activity.id, groupId: req.params.entityId },
      });
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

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
  if (!sheet) throw new AppError(400, 'The file has no worksheet');

  const headers: string[] = [];
  sheet.getRow(1).eachCell((cell, col) => {
    headers[col] = headerKey(cellText(cell.value));
  });

  const idKeys =
    type === 'individual'
      ? new Set(['studentemail', 'email'])
      : new Set(['groupcode', 'code']);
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
): Promise<{ valid: ImportValidRow[]; errors: ImportErrorRow[] }> {
  const errors: ImportErrorRow[] = [];
  const dupErrors = detectDuplicateIdentifiers(
    parsed.map((p) => ({ row: p.row, identifier: p.identifier })),
    activity.type === 'individual' ? 'student' : 'group code',
  );
  const dupRows = new Set(dupErrors.map((e) => e.row));
  errors.push(...dupErrors);

  const valid: ImportValidRow[] = [];

  if (activity.type === 'individual') {
    const emails = [...new Set(parsed.map((p) => p.identifier).filter(Boolean))];
    const students = await prisma.student.findMany({
      where: { email: { in: emails }, isActive: true },
      select: { id: true, email: true, fullName: true },
    });
    const byEmail = new Map(students.map((s) => [normalizeEmail(s.email), s]));

    for (const p of parsed) {
      if (dupRows.has(p.row)) continue;
      if (!p.identifier) {
        errors.push({ row: p.row, identifier: '', message: 'Student email is required' });
        continue;
      }
      const student = byEmail.get(p.identifier);
      if (!student) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: 'Student not found or inactive',
        });
        continue;
      }
      const marks = parseMarksValue(p.marksRaw);
      if (marks == null || Number.isNaN(marks)) {
        errors.push({ row: p.row, identifier: p.identifier, message: 'Marks must be numeric' });
        continue;
      }
      if (!Number.isInteger(marks) || marks < 0) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: 'Marks must be a non-negative integer',
        });
        continue;
      }
      if (marks > activity.maxMarks) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: `Exceeds maximum ${activity.maxMarks}`,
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
      where: { code: { in: codes, mode: 'insensitive' }, active: true },
      select: { id: true, code: true, name: true },
    });
    const byCode = new Map(groups.map((g) => [normalizeGroupCode(g.code), g]));

    for (const p of parsed) {
      if (dupRows.has(p.row)) continue;
      if (!p.identifier) {
        errors.push({ row: p.row, identifier: '', message: 'Group code is required' });
        continue;
      }
      const group = byCode.get(p.identifier);
      if (!group) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: 'Group not found or inactive',
        });
        continue;
      }
      const marks = parseMarksValue(p.marksRaw);
      if (marks == null || Number.isNaN(marks)) {
        errors.push({ row: p.row, identifier: p.identifier, message: 'Marks must be numeric' });
        continue;
      }
      if (!Number.isInteger(marks) || marks < 0) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: 'Marks must be a non-negative integer',
        });
        continue;
      }
      if (marks > activity.maxMarks) {
        errors.push({
          row: p.row,
          identifier: p.identifier,
          message: `Exceeds maximum ${activity.maxMarks}`,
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

async function writeTemplate(activity: Awaited<ReturnType<typeof loadActivity>>, format: 'xlsx' | 'csv') {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Scores');

  if (activity.type === 'individual') {
    sheet.columns = [
      { header: 'Student Email', key: 'email', width: 32 },
      { header: 'Student Name', key: 'name', width: 28 },
      { header: 'Group Code', key: 'group', width: 14 },
      { header: 'Marks', key: 'marks', width: 10 },
      { header: 'Remarks', key: 'remarks', width: 28 },
    ];
    const students = await prisma.student.findMany({
      where: { isActive: true },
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
    const groups = await prisma.group.findMany({
      where: { active: true },
      orderBy: { code: 'asc' },
    });
    for (const g of groups) {
      sheet.addRow({ code: g.code, name: g.name, marks: '', remarks: '' });
    }
  }
  sheet.getRow(1).font = { bold: true };
  return workbook;
}

activitiesRouter.get('/:id/template.xlsx', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const activity = await loadActivity(req.params.id);
    const workbook = await writeTemplate(activity, 'xlsx');
    const safe = activity.name.replace(/[^\w.-]+/g, '_').slice(0, 40);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safe}-scores-template.xlsx"`,
    );
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});

activitiesRouter.get('/:id/template.csv', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const activity = await loadActivity(req.params.id);
    const workbook = await writeTemplate(activity, 'csv');
    const safe = activity.name.replace(/[^\w.-]+/g, '_').slice(0, 40);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safe}-scores-template.csv"`);
    await workbook.csv.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});

activitiesRouter.post(
  '/:id/import/validate',
  requireAuth,
  requireAdmin,
  importUpload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) throw new AppError(400, 'File is required');
      const activity = await loadActivity(req.params.id);
      const parsed = await parseScoreImportFile(req.file, activity.type);
      if (parsed.length === 0) throw new AppError(400, 'No data rows found in the file');
      const { valid, errors } = await validateImportRows(activity, parsed);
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
  validateBody(commitSchema),
  async (req, res, next) => {
    try {
      const activity = await loadActivity(req.params.id);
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
            where: { id: { in: entityIds }, isActive: true },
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
            where: { id: { in: entityIds }, active: true },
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

      res.json({ created, updated, errors: 0 });
    } catch (err) {
      next(err);
    }
  },
);

activitiesRouter.get('/:id/export', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const activity = await loadActivity(req.params.id);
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
        Percentage: activity.maxMarks
          ? Math.round((s.marks / activity.maxMarks) * 1000) / 10
          : 0,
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
        Percentage: activity.maxMarks
          ? Math.round((s.marks / activity.maxMarks) * 1000) / 10
          : 0,
        Remarks: s.remarks ?? '',
      }));
    }

    const safe = activity.name.replace(/[^\w.-]+/g, '_').slice(0, 40);
    await sendTabularExport(res, rows, `${safe}-scores`, format);
  } catch (err) {
    next(err);
  }
});
