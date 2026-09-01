import { Router } from 'express';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { revokeAdminSessions, revokeAllSessionsExcept, bumpSessionVersionsExcept } from '../../lib/auth-sessions.js';
import { validateBody } from '../../middleware/validate.js';
import { requireAdmin, requireAuth, requireStaffOrChairman, type AuthedRequest } from '../../middleware/auth.js';
import { writeAudit } from '../../lib/audit.js';
import { verifyActingAdminPassword } from '../../lib/verify-admin-password.js';
import { realStudentWhere } from '../../lib/real-student.js';
import { getSettings, upsertSettings } from '../../lib/settings.js';
import {
  ensurePoliciesDir,
  policiesDir,
  sanitizePolicyFilename,
  tryParsePolicyUrl,
} from '../../lib/policy.js';
import { requireProgramScope, scopeQuery, type ScopedRequest } from '../../lib/program-scope.js';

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
    studentLeaderboardEnabled: z.boolean().optional(),
    studentGroupLeaderboardEnabled: z.boolean().optional(),
    nonAdminLoginsFrozen: z.boolean().optional(),
    inductionStartDate: z
      .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.null()])
      .optional()
      .transform((value) => (value === '' ? null : value)),
    inductionEndDate: z
      .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.null()])
      .optional()
      .transform((value) => (value === '' ? null : value)),
    registrationPolicySourceUrl: z
      .union([z.string().trim().max(2000), z.null()])
      .optional()
      .transform((value) => (value === '' || value == null ? null : value)),
  })
  .superRefine((value, ctx) => {
    if (value.registrationPolicySourceType === 'URL' && value.registrationPolicySourceUrl) {
      if (!tryParsePolicyUrl(value.registrationPolicySourceUrl)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter a valid http or https URL',
          path: ['registrationPolicySourceUrl'],
        });
      }
    }
    const start = value.inductionStartDate;
    const end = value.inductionEndDate;
    if ((start && !end) || (!start && end)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Induction start and end dates are required together',
        path: [start ? 'inductionEndDate' : 'inductionStartDate'],
      });
    }
    if (start && end && start > end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Induction start date must be on or before the end date',
        path: ['inductionStartDate'],
      });
    }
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

const createAdminSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(200),
    password: z.string().min(8),
    confirmPassword: z.string().min(8),
    role: z.enum(['admin', 'mentor', 'chairman']).optional().default('admin'),
    groupId: z.string().uuid().optional().nullable(),
    mustChangePassword: z.boolean().optional().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.role === 'mentor' && !value.groupId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Assign a group to the mentor',
        path: ['groupId'],
      });
    }
    if ((value.role === 'admin' || value.role === 'chairman') && value.groupId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Administrators are not assigned to a group',
        path: ['groupId'],
      });
    }
  });

const patchAdminSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().email().max(200).optional(),
  isActive: z.boolean().optional(),
  groupId: z.string().uuid().nullable().optional(),
});

const confirmPasswordSchema = z.object({
  password: z.string().min(1),
});

const resetPasswordSchema = z.object({
  password: z.string().min(8),
  confirmPassword: z.string().min(8),
  mustChangePassword: z.boolean().optional().default(true),
});

const adminSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  groupId: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  group: { select: { id: true, name: true, code: true } },
} as const;

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function publicAdmin(admin: {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'mentor' | 'chairman';
  groupId: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  group: { id: string; name: string; code: string } | null;
}) {
  return {
    id: admin.id,
    email: admin.email,
    name: admin.name,
    role: admin.role,
    groupId: admin.groupId,
    groupName: admin.group?.name ?? null,
    groupCode: admin.group?.code ?? null,
    isActive: admin.isActive,
    lastLoginAt: admin.lastLoginAt,
    createdAt: admin.createdAt,
  };
}

async function assertGroupAvailable(groupId: string, exceptUserId?: string) {
  const group = await prisma.group.findUnique({ where: { id: groupId } });
  if (!group) throw new AppError(404, 'Group not found');
  const taken = await prisma.adminUser.findFirst({
    where: {
      groupId,
      role: 'mentor',
      ...(exceptUserId ? { id: { not: exceptUserId } } : {}),
    },
  });
  if (taken) throw new AppError(409, 'This group already has a mentor', 'GROUP_ASSIGNED');
}

export const adminRouter = Router();

adminRouter.get('/settings', requireAuth, requireAdmin, requireProgramScope(), async (req: ScopedRequest, res, next) => {
  try {
    const scope = scopeQuery(req);
    res.json({ settings: await getSettings(scope.courseId) });
  } catch (err) {
    next(err);
  }
});

adminRouter.put(
  '/settings',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(settingsSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const settings = await upsertSettings(scope.courseId, req.body);
      res.json({ settings });
    } catch (err) {
      next(err);
    }
  },
);

const signOutAllSchema = z.object({
  freezeLogins: z.boolean(),
  password: z.string().min(1),
});

adminRouter.post(
  '/emergency/sign-out-all',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(signOutAllSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const sid = req.auth?.sid;
      const adminId = req.auth?.sub;
      if (!sid || !adminId) throw new AppError(401, 'Unauthorized');
      const { freezeLogins, password } = req.body as z.infer<typeof signOutAllSchema>;
      await verifyActingAdminPassword(adminId, password);
      await revokeAllSessionsExcept(sid);
      await bumpSessionVersionsExcept(adminId);
      if (freezeLogins) {
        await upsertSettings(scope.courseId, { nonAdminLoginsFrozen: true });
      }
      await writeAudit({
        actorId: adminId,
        actorRole: 'admin',
        action: 'emergency.sign_out_all',
        entityType: 'AuthSession',
        entityId: sid,
        metadata: { freezeLogins },
      });
      res.json({ ok: true, freezeLogins });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/settings/policy',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  policyUpload.single('file'),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      if (!req.file) throw new AppError(400, 'PDF file is required');
      const previous = await getSettings(scope.courseId);
      if (
        previous.registrationPolicyFilename &&
        previous.registrationPolicyFilename !== req.file.filename
      ) {
        const oldPath = `${policiesDir()}/${previous.registrationPolicyFilename}`;
        fs.unlink(oldPath, () => undefined);
      }
      const settings = await upsertSettings(scope.courseId, {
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
      prisma.student.count({ where: realStudentWhere }),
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
  requireStaffOrChairman,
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
          mustChangePassword: false,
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
      if (existing) throw new AppError(409, 'An account with this email already exists', 'DUPLICATE_EMAIL');

      const role = body.role ?? 'admin';
      const groupId = role === 'mentor' ? body.groupId ?? null : null;
      if (role === 'mentor') {
        if (!groupId) throw new AppError(400, 'Assign a group to the mentor');
        await assertGroupAvailable(groupId);
      }

      const admin = await prisma.adminUser.create({
        data: {
          email,
          name: body.name.trim(),
          passwordHash: await bcrypt.hash(body.password, 10),
          role,
          groupId,
          isActive: true,
          mustChangePassword: body.mustChangePassword ?? false,
        },
        select: adminSelect,
      });
      if (role === 'mentor' && groupId) {
        await writeAudit({
          actorId: (req as AuthedRequest).auth!.sub,
          actorRole: 'admin',
          action: 'mentor.group.assign',
          entityType: 'AdminUser',
          entityId: admin.id,
          metadata: { groupId },
        });
      }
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
      const body = req.body as z.infer<typeof patchAdminSchema>;
      const selfId = req.auth!.sub;

      const target = await prisma.adminUser.findUnique({ where: { id } });
      if (!target) throw new AppError(404, 'Admin not found');

      if (body.groupId !== undefined) {
        if (target.role !== 'mentor') {
          throw new AppError(400, 'Only mentors can be assigned to a group');
        }
        if (body.groupId) await assertGroupAvailable(body.groupId, id);
      }

      let nextEmail: string | undefined;
      if (body.email !== undefined) {
        nextEmail = normalizeEmail(body.email);
        if (nextEmail !== target.email) {
          const taken = await prisma.adminUser.findUnique({ where: { email: nextEmail } });
          if (taken) throw new AppError(409, 'An account with this email already exists', 'DUPLICATE_EMAIL');
        }
      }

      if (body.isActive === false) {
        if (target.id === selfId) {
          throw new AppError(400, 'You cannot deactivate your own account');
        }
        if (target.role === 'admin') {
          const activeCount = await prisma.adminUser.count({
            where: { isActive: true, role: 'admin' },
          });
          if (target.isActive && activeCount <= 1) {
            throw new AppError(400, 'Cannot deactivate the last active admin');
          }
        }
      }

      const previousGroupId = target.groupId;
      const admin = await prisma.adminUser.update({
        where: { id },
        data: {
          ...(body.name != null ? { name: body.name.trim() } : {}),
          ...(nextEmail != null ? { email: nextEmail } : {}),
          ...(body.isActive != null ? { isActive: body.isActive } : {}),
          ...(body.groupId !== undefined ? { groupId: body.groupId } : {}),
          ...(body.isActive === false ? { sessionVersion: { increment: 1 } } : {}),
        },
        select: adminSelect,
      });

      if (body.isActive === false) {
        await revokeAdminSessions(id);
      }
      if (body.groupId !== undefined && body.groupId !== previousGroupId) {
        await writeAudit({
          actorId: selfId,
          actorRole: 'admin',
          action: 'mentor.group.reassign',
          entityType: 'AdminUser',
          entityId: id,
          metadata: { fromGroupId: previousGroupId, toGroupId: body.groupId },
        });
      }

      res.json({ admin: publicAdmin(admin) });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/admins/:id/password',
  requireAuth,
  requireAdmin,
  validateBody(resetPasswordSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof resetPasswordSchema>;
      if (body.password !== body.confirmPassword) {
        throw new AppError(400, 'Passwords do not match');
      }
      const id = req.params.id;
      if (id === req.auth!.sub) {
        throw new AppError(400, 'Change your own password from Profile');
      }
      const target = await prisma.adminUser.findUnique({ where: { id } });
      if (!target) throw new AppError(404, 'Account not found');
      await prisma.adminUser.update({
        where: { id },
        data: {
          passwordHash: await bcrypt.hash(body.password, 10),
          mustChangePassword: body.mustChangePassword ?? true,
          sessionVersion: { increment: 1 },
        },
      });
      await revokeAdminSessions(id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.delete(
  '/admins/:id',
  requireAuth,
  requireAdmin,
  validateBody(confirmPasswordSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Admin id is required');
      const selfId = req.auth!.sub;
      await verifyActingAdminPassword(selfId, (req.body as z.infer<typeof confirmPasswordSchema>).password);
      if (id === selfId) throw new AppError(400, 'You cannot delete your own account');

      const target = await prisma.adminUser.findUnique({ where: { id } });
      if (!target) throw new AppError(404, 'Account not found');

      if (target.role === 'admin') {
        const adminCount = await prisma.adminUser.count({ where: { role: 'admin' } });
        if (adminCount <= 1) {
          throw new AppError(400, 'Cannot delete the last administrator');
        }
      }

      await writeAudit({
        actorId: selfId,
        actorRole: 'admin',
        action: target.role === 'mentor' ? 'mentor.delete' : 'admin.delete',
        entityType: 'AdminUser',
        entityId: id,
        metadata: { email: target.email, name: target.name, role: target.role, groupId: target.groupId },
      });
      await prisma.adminUser.delete({ where: { id } });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);
