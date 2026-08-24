import { Router } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { scheduleDailyScoreRefresh } from '../../lib/daily-score-engine.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireStudent } from '../../middleware/auth.js';
import { getSettings } from '../../lib/settings.js';
import { hashToken } from '../../lib/auth-sessions.js';
import { assertDevMode } from '../../lib/dev-prune.js';
import {
  encodeAttendanceQrPayload,
  newAttendanceToken,
  adminMarkAttendance,
  attendanceAdminStatus,
  serializeAdminSession,
  sessionIsToday,
  sessionTimesFromInput,
  sessionAttendanceExport,
  studentAttendanceContext,
  studentAttendanceDeepLink,
  studentAttendanceHistory,
  validateAndMark,
  issueAttendanceQrDisplay,
  deactivateAttendanceSession,
} from '../../lib/attendance.js';
import { sendTabularExport } from '../../lib/tabular-export.js';
import { realPresentAttendanceWhere } from '../../lib/real-student.js';
import { writeAudit } from '../../lib/audit.js';
import { confirmAdminPasswordSchema, verifyActingAdminPassword } from '../../lib/verify-admin-password.js';

const sessionSchema = z.object({
  name: z.string().trim().min(2),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Time must be HH:mm'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'Time must be HH:mm'),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  radiusMeters: z.number().int().min(20).max(2000).optional(),
});

const markSchema = z.object({
  token: z.string().min(8),
  name: z.string().trim().min(2),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Time must be HH:mm'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'Time must be HH:mm'),
  latitude: z.number(),
  longitude: z.number(),
  accuracy: z.number().optional(),
});

const activateSchema = z.preprocess(
  (value) => (value && typeof value === 'object' ? value : {}),
  z.object({ rotate: z.boolean().optional() }),
);

export const attendanceRouter = Router();

attendanceRouter.get('/context', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    res.json(await studentAttendanceContext(req.auth!.sub));
  } catch (err) {
    next(err);
  }
});

attendanceRouter.get('/history', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    res.json(await studentAttendanceHistory(req.auth!.sub));
  } catch (err) {
    next(err);
  }
});

attendanceRouter.post(
  '/mark',
  requireAuth,
  requireStudent,
  validateBody(markSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof markSchema>;
      const result = await validateAndMark(req.auth!.sub, body);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

attendanceRouter.get('/admin', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const sessions = await prisma.attendanceSession.findMany({
      include: { _count: { select: { records: { where: realPresentAttendanceWhere } } } },
      orderBy: [{ date: 'desc' }, { startsAt: 'asc' }],
    });
    res.json({ sessions: sessions.map((s) => serializeAdminSession(s)) });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.post('/admin', requireAuth, requireAdmin, validateBody(sessionSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof sessionSchema>;
    const settings = await getSettings();
    const { date, startsAt, endsAt } = sessionTimesFromInput(body);
    const token = newAttendanceToken();
    const session = await prisma.attendanceSession.create({
      data: {
        name: body.name,
        date,
        startsAt,
        endsAt,
        qrTokenHash: hashToken(token),
        qrExpiresAt: endsAt,
        active: false,
        latitude: body.latitude ?? settings.campusLatitude,
        longitude: body.longitude ?? settings.campusLongitude,
        radiusMeters: body.radiusMeters ?? settings.geofenceRadiusMeters,
      },
    });
    res.status(201).json({ session: serializeAdminSession(session, 0) });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.patch('/admin/:id', requireAuth, requireAdmin, validateBody(sessionSchema), async (req, res, next) => {
  try {
    const existing = await prisma.attendanceSession.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { records: { where: realPresentAttendanceWhere } } } },
    });
    if (!existing) throw new AppError(404, 'Session not found');
    const body = req.body as z.infer<typeof sessionSchema>;
    const { date, startsAt, endsAt } = sessionTimesFromInput(body);
    const deactivateOffDay = !sessionIsToday(date) && existing.active;
    if (deactivateOffDay) {
      await prisma.attendanceQrToken.deleteMany({ where: { sessionId: existing.id } });
    }
    const updated = await prisma.attendanceSession.update({
      where: { id: existing.id },
      data: {
        name: body.name,
        date,
        startsAt,
        endsAt,
        qrExpiresAt: endsAt,
        ...(deactivateOffDay ? { active: false } : {}),
      },
      include: { _count: { select: { records: { where: realPresentAttendanceWhere } } } },
    });
    res.json({ session: serializeAdminSession(updated) });
  } catch (err) {
    next(err);
  }
});

async function qrDisplayResponse(
  session: Parameters<typeof encodeAttendanceQrPayload>[0] & { id: string; active: boolean; _count?: { records: number } },
  token: string,
) {
  const qrDataUrl = await QRCode.toDataURL(encodeAttendanceQrPayload(session, token), {
    margin: 1,
    width: 1024,
    errorCorrectionLevel: 'M',
  });
  return {
    session: serializeAdminSession(session),
    token,
    qrDataUrl,
    deepLink: studentAttendanceDeepLink(),
  };
}

attendanceRouter.post(
  '/admin/:id/activate',
  requireAuth,
  requireAdmin,
  validateBody(activateSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const sessionId = req.params.id;
      if (!sessionId) throw new AppError(400, 'Session id is required');
      const rotate = Boolean((req.body as { rotate?: boolean }).rotate);
      const issued = await issueAttendanceQrDisplay({
        sessionId,
        adminId: req.auth!.sub,
        rotate,
      });
      res.json(await qrDisplayResponse(issued.session, issued.token));
    } catch (err) {
      next(err);
    }
  },
);

attendanceRouter.post('/admin/:id/deactivate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const sessionId = req.params.id;
    if (!sessionId) throw new AppError(400, 'Session id is required');
    const updated = await deactivateAttendanceSession(sessionId);
    res.json({ session: serializeAdminSession(updated) });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.delete(
  '/admin/:id',
  requireAuth,
  requireAdmin,
  validateBody(confirmAdminPasswordSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Session id is required');
      await verifyActingAdminPassword(req.auth!.sub, req.body.password as string);
      const session = await prisma.attendanceSession.findUnique({
        where: { id },
        include: { _count: { select: { records: { where: realPresentAttendanceWhere } } } },
      });
      if (!session) throw new AppError(404, 'Session not found');
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'attendance.session.delete',
        entityType: 'AttendanceSession',
        entityId: session.id,
        metadata: {
          name: session.name,
          presentCount: session._count.records,
        },
      });
      await prisma.attendanceSession.delete({ where: { id: session.id } });
      res.json({ ok: true, deletedPresentCount: session._count.records });
    } catch (err) {
      next(err);
    }
  },
);

attendanceRouter.get('/admin/:id/status', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const roster = req.query.roster === '1' || req.query.roster === 'true';
    res.json(await attendanceAdminStatus(String(req.params.id), { roster }));
  } catch (err) {
    next(err);
  }
});

attendanceRouter.get('/admin/:id/records', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const records = await prisma.attendanceRecord.findMany({
      where: { sessionId: req.params.id, ...realPresentAttendanceWhere },
      include: { student: { select: { id: true, fullName: true, email: true, phone: true, group: true } } },
      orderBy: { scannedAt: 'asc' },
    });
    res.json({ records });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.get('/admin/:id/export', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const format = String(req.query.format ?? 'xlsx');
    if (format !== 'xlsx' && format !== 'csv') {
      throw new AppError(400, 'Format must be xlsx or csv');
    }
    const { rows, filename } = await sessionAttendanceExport(req.params.id);
    await sendTabularExport(res, rows, filename, format);
  } catch (err) {
    next(err);
  }
});

attendanceRouter.put(
  '/admin/:id/records/:studentId',
  requireAuth,
  requireAdmin,
  validateBody(z.object({ status: z.enum(['present', 'absent']) })),
  async (req: AuthedRequest, res, next) => {
    try {
      const sessionId = req.params.id;
      const studentId = req.params.studentId;
      if (!sessionId || !studentId) throw new AppError(400, 'Session and student are required');
      const status = (req.body as { status: 'present' | 'absent' }).status;
      const result = await adminMarkAttendance({
        sessionId,
        studentId,
        adminId: req.auth!.sub,
        status,
      });
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'attendance.admin.mark',
        entityType: 'AttendanceRecord',
        entityId: `${sessionId}:${studentId}`,
        metadata: {
          sessionId,
          studentId,
          previous: result.previous,
          status,
          source: 'admin',
        },
      });
      const session = await prisma.attendanceSession.findUnique({
        where: { id: sessionId },
        select: { date: true },
      });
      scheduleDailyScoreRefresh(session?.date);
      res.json(result.roster);
    } catch (err) {
      next(err);
    }
  },
);

attendanceRouter.delete(
  '/admin/:id/records/:recordId',
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      assertDevMode();
      const record = await prisma.attendanceRecord.findFirst({
        where: { id: req.params.recordId, sessionId: req.params.id },
        include: { session: { select: { date: true } } },
      });
      if (!record) throw new AppError(404, 'Attendance record not found');
      await prisma.attendanceRecord.delete({ where: { id: record.id } });
      scheduleDailyScoreRefresh(record.session.date);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);
