import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { validateBody } from '../../middleware/validate.js';
import { requireAdmin, requireAuth } from '../../middleware/auth.js';
import { getSettings, upsertSettings } from '../../lib/settings.js';

const settingsSchema = z.object({
  chairmanVideoEnabled: z.boolean().optional(),
  genericFallbackEnabled: z.boolean().optional(),
  genericVideoFilename: z.string().optional(),
  defaultGroupCapacity: z.number().int().min(1).max(200).optional(),
  attendanceLocationEnabled: z.boolean().optional(),
  campusLatitude: z.number().optional(),
  campusLongitude: z.number().optional(),
  geofenceRadiusMeters: z.number().int().min(20).max(2000).optional(),
});

export const adminRouter = Router();

adminRouter.get('/settings', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    res.json({ settings: await getSettings() });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/settings', requireAuth, requireAdmin, validateBody(settingsSchema), async (req, res, next) => {
  try {
    const settings = await upsertSettings(req.body);
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/stats', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const [students, groups, quizzes, sessions] = await Promise.all([
      prisma.student.count(),
      prisma.group.count(),
      prisma.quiz.count(),
      prisma.attendanceSession.count(),
    ]);
    res.json({ students, groups, quizzes, sessions });
  } catch (err) {
    next(err);
  }
});
