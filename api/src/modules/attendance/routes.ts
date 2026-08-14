import { Router } from 'express';
import crypto from 'crypto';
import QRCode from 'qrcode';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireStudent } from '../../middleware/auth.js';
import { getSettings } from '../../lib/settings.js';
import { haversineMeters } from '../../lib/geo.js';
import { hashToken } from '../../lib/auth-sessions.js';

const sessionSchema = z.object({
  name: z.string().trim().min(2),
  date: z.string().min(8),
  startsAt: z.string().min(8),
  endsAt: z.string().min(8),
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

function newToken() {
  return crypto.randomBytes(24).toString('base64url');
}

attendanceRouter.get('/today', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const session = await prisma.attendanceSession.findFirst({
      where: { date: { gte: start, lt: end } },
      include: { records: { where: { studentId: req.auth!.sub } } },
    });
    if (!session) return res.json({ session: null, record: null });
    const now = new Date();
    const already = session.records[0] ?? null;
    const status = already
      ? 'present'
      : now < session.startsAt
        ? 'upcoming'
        : now > session.endsAt || !session.active
          ? 'closed'
          : 'pending';
    res.json({
      session: {
        id: session.id,
        name: session.name,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        active: session.active,
        status,
      },
      record: already,
    });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.post(
  '/validate-and-mark',
  requireAuth,
  requireStudent,
  validateBody(markSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const { token, latitude, longitude, accuracy } = req.body as z.infer<typeof markSchema>;
      const settings = await getSettings();
      const session = await prisma.attendanceSession.findUnique({
        where: { qrTokenHash: hashToken(token) },
      });
      if (!session) throw new AppError(400, 'Invalid attendance QR', 'INVALID_QR');
      const now = new Date();
      if (!session.active) throw new AppError(400, 'Attendance for this session is currently closed.', 'INACTIVE');
      if (now < session.startsAt || now > session.endsAt || now > session.qrExpiresAt) {
        throw new AppError(400, 'Attendance for this session is currently closed.', 'WINDOW_CLOSED');
      }
      const existing = await prisma.attendanceRecord.findUnique({
        where: { studentId_sessionId: { studentId: req.auth!.sub, sessionId: session.id } },
      });
      if (existing) {
        throw new AppError(409, 'Your attendance has already been recorded.', 'DUPLICATE_ATTENDANCE');
      }

      const lat = session.latitude;
      const lng = session.longitude;
      const radius = session.radiusMeters;
      if (settings.attendanceLocationEnabled) {
        const distance = haversineMeters(lat, lng, latitude, longitude);
        if (distance > radius) {
          throw new AppError(
            400,
            `You are outside the allowed campus area (${Math.round(distance)} m). Move closer and try again.`,
            'OUTSIDE_GEOFENCE',
            { distanceMeters: Math.round(distance), radiusMeters: radius },
          );
        }
        const record = await prisma.attendanceRecord.create({
          data: {
            studentId: req.auth!.sub,
            sessionId: session.id,
            latitude,
            longitude,
            accuracy: accuracy ?? null,
            distanceMeters: distance,
            status: 'present',
          },
        });
        return res.json({ record, message: 'Attendance marked successfully for today\'s session.' });
      }

      const record = await prisma.attendanceRecord.create({
        data: {
          studentId: req.auth!.sub,
          sessionId: session.id,
          latitude,
          longitude,
          accuracy: accuracy ?? null,
          distanceMeters: 0,
          status: 'present',
        },
      });
      res.json({ record, message: 'Attendance marked successfully for today\'s session.' });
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
    res.json({
      sessions: sessions.map((s) => ({
        ...s,
        presentCount: s._count.records,
        qrTokenHash: undefined,
      })),
    });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.post('/admin', requireAuth, requireAdmin, validateBody(sessionSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof sessionSchema>;
    const settings = await getSettings();
    const token = newToken();
    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(body.endsAt);
    const session = await prisma.attendanceSession.create({
      data: {
        name: body.name,
        date: new Date(body.date),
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
    res.status(201).json({ session: { ...session, token } });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.post('/admin/:id/activate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const session = await prisma.attendanceSession.findUnique({ where: { id: req.params.id } });
    if (!session) throw new AppError(404, 'Session not found');
    const token = newToken();
    const updated = await prisma.attendanceSession.update({
      where: { id: session.id },
      data: {
        active: true,
        qrTokenHash: hashToken(token),
        qrExpiresAt: session.endsAt,
      },
    });
    const origin = (req.headers.origin as string | undefined) ?? 'http://localhost:5173';
    const payload = `${origin.replace(/\/$/, '')}/attendance?t=${encodeURIComponent(token)}`;
    const qrDataUrl = await QRCode.toDataURL(payload, { margin: 1, width: 360 });
    res.json({ session: updated, token, qrDataUrl, payload });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.post('/admin/:id/deactivate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const updated = await prisma.attendanceSession.update({
      where: { id: req.params.id },
      data: { active: false },
    });
    res.json({ session: updated });
  } catch (err) {
    next(err);
  }
});

attendanceRouter.get('/admin/:id/qr', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const session = await prisma.attendanceSession.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { records: true } } },
    });
    if (!session) throw new AppError(404, 'Session not found');
    res.json({
      session: {
        id: session.id,
        name: session.name,
        active: session.active,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        presentCount: session._count.records,
      },
    });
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
