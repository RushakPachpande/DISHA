import { Router } from 'express';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { revokeAdminSessions } from '../../lib/auth-sessions.js';
import { validateBody } from '../../middleware/validate.js';
import { requireAdmin, requireAuth, type AuthedRequest } from '../../middleware/auth.js';
import { getSettings, upsertSettings } from '../../lib/settings.js';
import {
  ensurePoliciesDir,
  policiesDir,
  sanitizePolicyFilename,
  tryParsePolicyUrl,
} from '../../lib/policy.js';

ensurePoliciesDir();

const policyUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, policiesDir()),
    filename: (_req, file, cb) => cb(null, sanitizePolicyFilename(file.originalname)),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== 'application/pdf' && !file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(new Error('Only PDF uploads are allowed'));
      return;
    }
    cb(null, true);
  },
});

const settingsSchema = z
  .object({
    chairmanVideoEnabled: z.boolean().optional(),
    genericFallbackEnabled: z.boolean().optional(),
    genericVideoFilename: z.string().optional(),
    defaultGroupCapacity: z.number().int().min(1).max(200).optional(),
    attendanceLocationEnabled: z.boolean().optional(),
    campusLatitude: z.number().optional(),
    campusLongitude: z.number().optional(),
    geofenceRadiusMeters: z.number().int().min(20).max(2000).optional(),
    registrationPolicyEnabled: z.boolean().optional(),
    registrationPolicyLabel: z.string().trim().min(1).max(80).optional(),
    registrationPolicyMessage: z
      .union([z.string().trim().max(500), z.null()])
      .optional()
      .transform((value) => (value === '' ? null : value)),
    registrationPolicySourceType: z.enum(['FILE', 'URL']).optional(),
    registrationPolicySourceUrl: z
      .union([z.string().trim().max(2000), z.null()])
      .optional()
      .transform((value) => (value === '' || value == null ? null : value)),
  })
  .superRefine((value, ctx) => {
    if (value.registrationPolicySourceType !== 'URL' || !value.registrationPolicySourceUrl) return;
    if (tryParsePolicyUrl(value.registrationPolicySourceUrl)) return;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Enter a valid http or https URL',
      path: ['registrationPolicySourceUrl'],
    });
  })
  .transform((value) => {
    if (!value.registrationPolicySourceUrl) return value;
    const parsed = tryParsePolicyUrl(value.registrationPolicySourceUrl);
    return parsed ? { ...value, registrationPolicySourceUrl: parsed } : value;
  });

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
  confirmPassword: z.string().min(8),
});

const createAdminSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  password: z.string().min(8),
  confirmPassword: z.string().min(8),
});

const patchAdminSchema = z.object({
  isActive: z.boolean(),
});

const adminSelect = {
  id: true,
  email: true,
  name: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function publicAdmin(admin: {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}) {
  return admin;
}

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

adminRouter.post(
  '/settings/policy',
  requireAuth,
  requireAdmin,
  policyUpload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) throw new AppError(400, 'PDF file is required');
      const previous = await getSettings();
      if (
        previous.registrationPolicyFilename &&
        previous.registrationPolicyFilename !== req.file.filename
      ) {
        const oldPath = `${policiesDir()}/${previous.registrationPolicyFilename}`;
        fs.unlink(oldPath, () => undefined);
      }
      const settings = await upsertSettings({
        registrationPolicyFilename: req.file.filename,
        registrationPolicySourceType: 'FILE',
      });
      res.json({ settings, filename: req.file.filename });
    } catch (err) {
      next(err);
    }
  },
);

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

adminRouter.post(
  '/account/password',
  requireAuth,
  requireAdmin,
  validateBody(changePasswordSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof changePasswordSchema>;
      if (body.newPassword !== body.confirmPassword) {
        throw new AppError(400, 'Passwords do not match');
      }
      const adminId = req.auth!.sub;
      const admin = await prisma.adminUser.findUnique({ where: { id: adminId } });
      if (!admin || !admin.isActive) throw new AppError(401, 'Unauthorized');

      const ok = await bcrypt.compare(body.currentPassword, admin.passwordHash);
      if (!ok) throw new AppError(400, 'Current password is incorrect');

      if (await bcrypt.compare(body.newPassword, admin.passwordHash)) {
        throw new AppError(400, 'New password must be different from the current password');
      }

      await prisma.adminUser.update({
        where: { id: adminId },
        data: {
          passwordHash: await bcrypt.hash(body.newPassword, 10),
          sessionVersion: { increment: 1 },
        },
      });
      await revokeAdminSessions(adminId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.get('/admins', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const admins = await prisma.adminUser.findMany({
      select: adminSelect,
      orderBy: [{ name: 'asc' }, { email: 'asc' }],
    });
    res.json({ admins: admins.map(publicAdmin) });
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/admins',
  requireAuth,
  requireAdmin,
  validateBody(createAdminSchema),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof createAdminSchema>;
      if (body.password !== body.confirmPassword) {
        throw new AppError(400, 'Passwords do not match');
      }
      const email = normalizeEmail(body.email);
      const existing = await prisma.adminUser.findUnique({ where: { email } });
      if (existing) throw new AppError(409, 'An admin with this email already exists', 'DUPLICATE_EMAIL');

      const admin = await prisma.adminUser.create({
        data: {
          email,
          name: body.name.trim(),
          passwordHash: await bcrypt.hash(body.password, 10),
          isActive: true,
        },
        select: adminSelect,
      });
      res.status(201).json({ admin: publicAdmin(admin) });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.patch(
  '/admins/:id',
  requireAuth,
  requireAdmin,
  validateBody(patchAdminSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Admin id is required');
      const { isActive } = req.body as z.infer<typeof patchAdminSchema>;
      const selfId = req.auth!.sub;

      const target = await prisma.adminUser.findUnique({ where: { id } });
      if (!target) throw new AppError(404, 'Admin not found');

      if (!isActive) {
        if (target.id === selfId) {
          throw new AppError(400, 'You cannot deactivate your own account');
        }
        const activeCount = await prisma.adminUser.count({ where: { isActive: true } });
        if (target.isActive && activeCount <= 1) {
          throw new AppError(400, 'Cannot deactivate the last active admin');
        }
      }

      const admin = await prisma.adminUser.update({
        where: { id },
        data: {
          isActive,
          ...(!isActive ? { sessionVersion: { increment: 1 } } : {}),
        },
        select: adminSelect,
      });

      if (!isActive) {
        await revokeAdminSessions(id);
      }

      res.json({ admin: publicAdmin(admin) });
    } catch (err) {
      next(err);
    }
  },
);
