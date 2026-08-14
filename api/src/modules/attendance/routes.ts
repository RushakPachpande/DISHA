import { Router } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireStudent } from '../../middleware/auth.js';
import { getSettings } from '../../lib/settings.js';
import { hashToken } from '../../lib/auth-sessions.js';
import {
  assertSessionWindow,
  combineDateTime,
  newAttendanceToken,
  serializeAdminSession,
  studentAttendanceContext,
  studentAttendanceDeepLink,
  validateAndMark,
} from '../../lib/attendance.js';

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
  latitude: z.number(),
  longitude: z.number(),
  accuracy: z.number().optional(),
});

export const attendanceRouter = Router();

attendanceRouter.get('/context', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    res.json(await studentAttendanceContext(req.auth!.sub));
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
      include: { _count: { select: { records: true } } },
      orderBy: { date: 'desc' },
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
    const startsAt = combineDateTime(body.scheduledDate, body.startTime);
    const endsAt = combineDateTime(body.scheduledDate, body.endTime);
    assertSessionWindow(body.scheduledDate, startsAt, endsAt);

    const token = newAttendanceToken();
    const session = await prisma.attendanceSession.create({
      data: {
        name: body.name,
        date: new Date(body.scheduledDate),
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

attendanceRouter.post('/admin/:id/activate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const session = await prisma.attendanceSession.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { records: true } } },
    });
    if (!session) throw new AppError(404, 'Session not found');
    const token = newAttendanceToken();
    const updated = await prisma.attendanceSession.update({
      where: { id: session.id },
      data: {
        active: true,
        qrTokenHash: hashToken(token),
        qrExpiresAt: session.endsAt,
      },
      include: { _count: { select: { records: true } } },
    });
    const qrDataUrl = await QRCode.toDataURL(token, {
      margin: 1,
      width: 1024,
      errorCorrectionLevel: 'H',
    });
    res.json({
      session: serializeAdminSession(updated),
      token,
      qrDataUrl,
      deepLink: studentAttendanceDeepLink(),
    });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.post('/admin/:id/deactivate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const updated = await prisma.attendanceSession.update({
      where: { id: req.params.id },
      data: { active: false },
      include: { _count: { select: { records: true } } },
    });
    res.json({ session: serializeAdminSession(updated) });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.delete('/admin/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const session = await prisma.attendanceSession.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { records: true } } },
    });
    if (!session) throw new AppError(404, 'Session not found');
    await prisma.attendanceSession.delete({ where: { id: session.id } });
    res.json({ ok: true, deletedPresentCount: session._count.records });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.get('/admin/:id/status', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const session = await prisma.attendanceSession.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { records: true } } },
    });
    if (!session) throw new AppError(404, 'Session not found');
    res.json({ session: serializeAdminSession(session) });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.get('/admin/:id/records', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const records = await prisma.attendanceRecord.findMany({
      where: { sessionId: req.params.id },
      include: { student: { select: { id: true, fullName: true, email: true, phone: true, group: true } } },
      orderBy: { scannedAt: 'asc' },
    });
    res.json({ records });
  } catch (err) {
    next(err);
  }
});
