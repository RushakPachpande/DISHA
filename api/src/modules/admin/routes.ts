import { Router } from 'express';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { pdfUploadRejectedMessage } from '../../lib/user-facing-error.js';
import {
  revokeAdminSessions,
  revokePortalSessions,
  revokeProgramSessionsExcept,
  bumpProgramSessionVersionsExcept,
  signOutStudentsForCourse,
  signOutMentorsForCourse,
  signOutCourseAdminsForCourse,
  signOutRolesForCourse,
  sessionRolesAffectedBySettingsChange,
  type SignOutRole,
} from '../../lib/auth-sessions.js';
import { validateBody } from '../../middleware/validate.js';
import {
  requireAdmin,
  requireAdminOrHod,
  requireAuth,
  requireStaffOrChairman,
  requireSuperAdmin,
  type AuthedRequest,
} from '../../middleware/auth.js';
import { writeAudit } from '../../lib/audit.js';
import { signToken } from '../../lib/jwt.js';
import { verifyActingAdminPassword } from '../../lib/verify-admin-password.js';
import { realStudentWhere } from '../../lib/real-student.js';
import { getSettings, upsertSettings } from '../../lib/settings.js';
import { emitInvalidate } from '../../socket/emitter.js';
import {
  ensurePoliciesDir,
  policiesDir,
  sanitizePolicyFilename,
  tryParsePolicyUrl,
} from '../../lib/policy.js';
import {
  filterQuery,
  requireProgramFilter,
  requireProgramScope,
  scopeQuery,
  type ScopedRequest,
} from '../../lib/program-scope.js';
import { isCourseScopedAdmin, loadPortalActor } from '../../lib/portal-actor.js';
import {
  assertEmailAvailable,
  findPortalUserById,
  sessionSubjectForKind,
  updatePortalPassword,
} from '../../lib/portal-identity.js';

ensurePoliciesDir();

const policyUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, policiesDir()),
    filename: (_req, file, cb) => cb(null, sanitizePolicyFilename(file.originalname)),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== 'application/pdf' && !file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(new AppError(400, pdfUploadRejectedMessage(file.originalname)));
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
    studentIndividualLeaderboardEnabled: z.boolean().optional(),
    studentIndividualTodayEnabled: z.boolean().optional(),
    studentIndividualOverallEnabled: z.boolean().optional(),
    studentGroupLeaderboardEnabled: z.boolean().optional(),
    studentGroupTodayEnabled: z.boolean().optional(),
    studentGroupOverallEnabled: z.boolean().optional(),
    nonAdminLoginsFrozen: z.boolean().optional(),
    multiDeviceMaster: z.boolean().optional(),
    multiDeviceStudent: z.boolean().optional(),
    multiDeviceMentor: z.boolean().optional(),
    multiDeviceAdmin: z.boolean().optional(),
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
    role: z.enum(['admin', 'mentor', 'chairman', 'super_admin', 'hod']).optional().default('admin'),
    groupId: z.string().uuid().optional().nullable(),
    courseId: z.string().uuid().optional().nullable(),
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
    if ((value.role === 'admin' || value.role === 'hod') && !value.courseId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          value.role === 'hod' ? 'Assign a course to the HOD' : 'Assign a course to the admin',
        path: ['courseId'],
      });
    }
    if (
      (value.role === 'admin' ||
        value.role === 'hod' ||
        value.role === 'chairman' ||
        value.role === 'super_admin') &&
      value.groupId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Administrators are not assigned to a group',
        path: ['groupId'],
      });
    }
    if (
      (value.role === 'chairman' || value.role === 'super_admin' || value.role === 'mentor') &&
      value.courseId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Only college admins and HODs are assigned to a course',
        path: ['courseId'],
      });
    }
  });

const patchAdminSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().email().max(200).optional(),
  isActive: z.boolean().optional(),
  groupId: z.string().uuid().nullable().optional(),
  courseId: z.string().uuid().nullable().optional(),
});

const confirmPasswordSchema = z.object({
  password: z.string().min(1),
});

const resetPasswordSchema = z.object({
  password: z.string().min(8),
  confirmPassword: z.string().min(8),
  mustChangePassword: z.boolean().optional().default(true),
});

const courseSelect = {
  id: true,
  name: true,
  code: true,
  collegeId: true,
  college: { select: { id: true, name: true } },
} as const;

const adminUserSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  courseId: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  course: { select: courseSelect },
} as const;

const mentorUserSelect = {
  id: true,
  email: true,
  name: true,
  groupId: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  group: {
    select: {
      id: true,
      name: true,
      code: true,
      courseId: true,
      course: { select: courseSelect },
    },
  },
} as const;

const hodUserSelect = {
  id: true,
  email: true,
  name: true,
  courseId: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  course: { select: courseSelect },
} as const;

const chairmanUserSelect = {
  id: true,
  email: true,
  name: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

type CoursePayload = {
  id: string;
  name: string;
  code: string;
  collegeId: string;
  college: { id: string; name: string } | null;
};

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function publicAdmin(admin: {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'mentor' | 'chairman' | 'super_admin' | 'hod';
  groupId: string | null;
  courseId: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  group: {
    id: string;
    name: string;
    code: string;
    courseId: string | null;
    course: CoursePayload | null;
  } | null;
  course: CoursePayload | null;
}) {
  const effectiveCourse: CoursePayload | null = admin.course ?? admin.group?.course ?? null;
  const courseId = admin.courseId ?? admin.group?.courseId ?? effectiveCourse?.id ?? null;
  return {
    id: admin.id,
    email: admin.email,
    name: admin.name,
    role: admin.role,
    groupId: admin.groupId,
    groupName: admin.group?.name ?? null,
    groupCode: admin.group?.code ?? null,
    courseId,
    collegeId: effectiveCourse?.collegeId ?? null,
    courseName: effectiveCourse?.name ?? null,
    collegeName: effectiveCourse?.college?.name ?? null,
    course: effectiveCourse
      ? {
          id: effectiveCourse.id,
          name: effectiveCourse.name,
          code: effectiveCourse.code,
          collegeId: effectiveCourse.collegeId,
          college: effectiveCourse.college,
        }
      : null,
    isActive: admin.isActive,
    lastLoginAt: admin.lastLoginAt,
    createdAt: admin.createdAt,
  };
}

function publicFromAdminUser(row: {
  id: string;
  email: string;
  name: string;
  role: string;
  courseId: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  course: CoursePayload | null;
}) {
  return publicAdmin({
    ...row,
    role: row.role as 'admin' | 'super_admin',
    groupId: null,
    group: null,
  });
}

function publicFromMentor(row: {
  id: string;
  email: string;
  name: string;
  groupId: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  group: {
    id: string;
    name: string;
    code: string;
    courseId: string | null;
    course: CoursePayload | null;
  } | null;
}) {
  return publicAdmin({
    ...row,
    role: 'mentor',
    courseId: null,
    course: null,
  });
}

function publicFromHod(row: {
  id: string;
  email: string;
  name: string;
  courseId: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  course: CoursePayload | null;
}) {
  return publicAdmin({
    ...row,
    role: 'hod',
    groupId: null,
    group: null,
  });
}

function publicFromChairman(row: {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}) {
  return publicAdmin({
    ...row,
    role: 'chairman',
    groupId: null,
    courseId: null,
    group: null,
    course: null,
  });
}

/** Mentors may only move between groups in the same course. */
async function assertMentorGroupSameCourse(
  currentGroupId: string | null | undefined,
  nextGroupId: string,
) {
  if (!currentGroupId || currentGroupId === nextGroupId) return;
  const [current, next] = await Promise.all([
    prisma.group.findUnique({ where: { id: currentGroupId }, select: { courseId: true } }),
    prisma.group.findUnique({ where: { id: nextGroupId }, select: { courseId: true } }),
  ]);
  if (!next?.courseId) throw new AppError(400, 'Group must belong to a course');
  if (current?.courseId && current.courseId !== next.courseId) {
    throw new AppError(400, 'Mentors can only be assigned to groups in their course');
  }
}

async function assertGroupAvailable(groupId: string, exceptUserId?: string) {
  const group = await prisma.group.findUnique({
    where: { id: groupId },
    select: { id: true, courseId: true },
  });
  if (!group) throw new AppError(404, 'Group not found');
  const taken = await prisma.mentorUser.findFirst({
    where: {
      groupId,
      ...(exceptUserId ? { id: { not: exceptUserId } } : {}),
    },
  });
  if (taken) throw new AppError(409, 'This group already has a mentor', 'GROUP_ASSIGNED');
  return group;
}

async function assertMentorGroupInActorScope(req: AuthedRequest, groupId: string) {
  const actor = await loadPortalActor(req);
  if (!isCourseScopedAdmin(actor)) return;
  const group = await prisma.group.findUnique({
    where: { id: groupId },
    select: { courseId: true },
  });
  if (!group?.courseId || group.courseId !== actor.courseId) {
    throw new AppError(403, 'Not allowed for this group');
  }
}

function isElevatedAdminRole(role: string) {
  return role === 'admin' || role === 'super_admin';
}

function requiresSuperAdminForTarget(role: string) {
  return role === 'admin' || role === 'chairman' || role === 'super_admin' || role === 'hod';
}

async function loadPortalTargetOrThrow(id: string) {
  const target = await findPortalUserById(id);
  if (!target) throw new AppError(404, 'Account not found');
  return target;
}

export const adminRouter = Router();

adminRouter.get(
  '/settings',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      res.json({ settings: await getSettings(scope.courseId) });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.put(
  '/settings',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(settingsSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const previous = await getSettings(scope.courseId);
      const settings = await upsertSettings(scope.courseId, req.body);
      const affected = sessionRolesAffectedBySettingsChange(previous, settings);
      if (affected.length > 0) {
        // Keep the acting admin signed in when course-admin sessions are kicked by a toggle change.
        await signOutRolesForCourse(scope.courseId, affected, req.auth?.sub);
      }
      emitInvalidate(
        { courseId: scope.courseId },
        {
          tags: ['settings', 'leaderboards', 'dashboard', 'attendance'],
          courseId: scope.courseId,
        },
      );
      res.json({ settings, signedOutRoles: affected });
    } catch (err) {
      next(err);
    }
  },
);

const signOutRoleSchema = z.object({
  role: z.enum(['student', 'mentor', 'admin', 'all']),
  password: z.string().min(1),
  freezeLogins: z.boolean().optional(),
});

adminRouter.post(
  '/emergency/sign-out-role',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(signOutRoleSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const sid = req.auth?.sid;
      const adminId = req.auth?.sub;
      if (!sid || !adminId) throw new AppError(401, 'Unauthorized');
      const body = req.body as z.infer<typeof signOutRoleSchema>;
      const role = body.role as SignOutRole;
      await verifyActingAdminPassword(adminId, body.password);

      let token: string | undefined;
      if (role === 'all') {
        await revokeProgramSessionsExcept(scope.courseId, sid, adminId);
        await bumpProgramSessionVersionsExcept(scope.courseId, adminId);
        const actor = await prisma.adminUser.update({
          where: { id: adminId },
          data: { sessionVersion: { increment: 1 } },
          select: { id: true, role: true, sessionVersion: true },
        });
        token = signToken({
          sub: actor.id,
          role: actor.role,
          sid,
          sessionVersion: actor.sessionVersion,
          typ: 'admin',
        });
      } else if (role === 'student') {
        await signOutStudentsForCourse(scope.courseId);
      } else if (role === 'mentor') {
        await signOutMentorsForCourse(scope.courseId);
      } else {
        // Course admins only; keep acting admin signed in (all their devices).
        await signOutCourseAdminsForCourse(scope.courseId, adminId);
      }

      if (body.freezeLogins) {
        await upsertSettings(scope.courseId, { nonAdminLoginsFrozen: true });
      }

      await writeAudit({
        actorId: adminId,
        actorRole: 'admin',
        action: 'emergency.sign_out_role',
        entityType: 'AuthSession',
        entityId: sid,
        metadata: {
          role,
          freezeLogins: Boolean(body.freezeLogins),
          collegeId: scope.collegeId,
          courseId: scope.courseId,
        },
      });
      res.json({
        ok: true,
        role,
        freezeLogins: Boolean(body.freezeLogins),
        collegeId: scope.collegeId,
        courseId: scope.courseId,
        ...(token ? { token } : {}),
      });
    } catch (err) {
      next(err);
    }
  },
);

/** @deprecated Prefer POST /emergency/sign-out-role with role=all */
adminRouter.post(
  '/emergency/sign-out-all',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(z.object({ freezeLogins: z.boolean(), password: z.string().min(1) })),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const sid = req.auth?.sid;
      const adminId = req.auth?.sub;
      if (!sid || !adminId) throw new AppError(401, 'Unauthorized');
      const { freezeLogins, password } = req.body as { freezeLogins: boolean; password: string };
      await verifyActingAdminPassword(adminId, password);
      await revokeProgramSessionsExcept(scope.courseId, sid, adminId);
      await bumpProgramSessionVersionsExcept(scope.courseId, adminId);
      const actor = await prisma.adminUser.update({
        where: { id: adminId },
        data: { sessionVersion: { increment: 1 } },
        select: { id: true, role: true, sessionVersion: true },
      });
      const token = signToken({
        sub: actor.id,
        role: actor.role,
        sid,
        sessionVersion: actor.sessionVersion,
        typ: 'admin',
      });
      if (freezeLogins) {
        await upsertSettings(scope.courseId, { nonAdminLoginsFrozen: true });
      }
      await writeAudit({
        actorId: adminId,
        actorRole: 'admin',
        action: 'emergency.sign_out_all',
        entityType: 'AuthSession',
        entityId: sid,
        metadata: {
          freezeLogins,
          collegeId: scope.collegeId,
          courseId: scope.courseId,
        },
      });
      res.json({
        ok: true,
        freezeLogins,
        collegeId: scope.collegeId,
        courseId: scope.courseId,
        token,
      });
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
      emitInvalidate(
        { courseId: scope.courseId },
        { tags: ['settings', 'dashboard'], courseId: scope.courseId },
      );
      res.json({ settings, filename: req.file.filename });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.get(
  '/stats',
  requireAuth,
  requireAdmin,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      const [students, groups, quizzes, sessions] = await Promise.all([
        prisma.student.count({
          where: {
            ...realStudentWhere,
            collegeId: { in: filter.collegeIds },
            courseId: { in: filter.courseIds },
          },
        }),
        prisma.group.count({ where: { courseId: { in: filter.courseIds } } }),
        prisma.quiz.count({ where: { courseId: { in: filter.courseIds } } }),
        prisma.attendanceSession.count({ where: { courseId: { in: filter.courseIds } } }),
      ]);
      res.json({ students, groups, quizzes, sessions });
    } catch (err) {
      next(err);
    }
  },
);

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
      const portal = await findPortalUserById(adminId, req.auth!.role);
      if (!portal || !portal.isActive) throw new AppError(401, 'Unauthorized');

      const ok = await bcrypt.compare(body.currentPassword, portal.passwordHash);
      if (!ok) throw new AppError(400, 'Current password is incorrect');

      if (await bcrypt.compare(body.newPassword, portal.passwordHash)) {
        throw new AppError(400, 'New password must be different from the current password');
      }

      await updatePortalPassword(portal.kind, portal.id, await bcrypt.hash(body.newPassword, 10), {
        mustChangePassword: false,
      });
      await revokePortalSessions(sessionSubjectForKind(portal.kind, portal.id));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.get(
  '/admins',
  requireAuth,
  requireAdminOrHod,
  async (req: AuthedRequest, res, next) => {
    try {
      const actor = await loadPortalActor(req);
      if (actor.role === 'super_admin') {
        const [admins, mentors, hods, chairmen] = await Promise.all([
          prisma.adminUser.findMany({
            select: adminUserSelect,
            orderBy: [{ name: 'asc' }, { email: 'asc' }],
          }),
          prisma.mentorUser.findMany({
            select: mentorUserSelect,
            orderBy: [{ name: 'asc' }, { email: 'asc' }],
          }),
          prisma.hodUser.findMany({
            select: hodUserSelect,
            orderBy: [{ name: 'asc' }, { email: 'asc' }],
          }),
          prisma.chairmanUser.findMany({
            select: chairmanUserSelect,
            orderBy: [{ name: 'asc' }, { email: 'asc' }],
          }),
        ]);
        const combined = [
          ...admins.map(publicFromAdminUser),
          ...mentors.map(publicFromMentor),
          ...hods.map(publicFromHod),
          ...chairmen.map(publicFromChairman),
        ].sort((a, b) => a.name.localeCompare(b.name) || a.email.localeCompare(b.email));
        res.json({ admins: combined });
        return;
      }
      const mentors = await prisma.mentorUser.findMany({
        where: {
          ...(isCourseScopedAdmin(actor) && actor.courseId
            ? { group: { courseId: actor.courseId } }
            : {}),
        },
        select: mentorUserSelect,
        orderBy: [{ name: 'asc' }, { email: 'asc' }],
      });
      res.json({ admins: mentors.map(publicFromMentor) });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/admins',
  requireAuth,
  requireAdmin,
  validateBody(createAdminSchema),
  async (req, res, next) => {
    try {
      const actor = await loadPortalActor(req as AuthedRequest);
      const body = req.body as z.infer<typeof createAdminSchema>;
      if (body.password !== body.confirmPassword) {
        throw new AppError(400, 'Passwords do not match');
      }
      const role = body.role ?? 'admin';
      if (role !== 'mentor' && actor.role !== 'super_admin') {
        throw new AppError(403, 'Only Super Admin can create this account type');
      }
      if (role === 'mentor' && actor.role !== 'super_admin' && actor.role !== 'admin') {
        throw new AppError(403, 'Forbidden');
      }

      const email = normalizeEmail(body.email);
      await assertEmailAvailable(email);

      const groupId = role === 'mentor' ? (body.groupId ?? null) : null;
      const courseId: string | null =
        role === 'admin' || role === 'hod' ? (body.courseId ?? null) : null;
      const passwordHash = await bcrypt.hash(body.password, 10);
      const mustChangePassword = body.mustChangePassword ?? false;

      if (role === 'mentor') {
        if (!groupId) throw new AppError(400, 'Assign a group to the mentor');
        const group = await assertGroupAvailable(groupId);
        if (!group.courseId) throw new AppError(400, 'Group must belong to a course');
        if (isCourseScopedAdmin(actor) && group.courseId !== actor.courseId) {
          throw new AppError(403, 'Mentors must be assigned to a group in your course');
        }
        const mentor = await prisma.mentorUser.create({
          data: {
            email,
            name: body.name.trim(),
            passwordHash,
            groupId,
            isActive: true,
            mustChangePassword,
          },
          select: mentorUserSelect,
        });
        await writeAudit({
          actorId: (req as AuthedRequest).auth!.sub,
          actorRole: actor.role,
          action: 'mentor.group.assign',
          entityType: 'MentorUser',
          entityId: mentor.id,
          metadata: { groupId },
        });
        res.status(201).json({ admin: publicFromMentor(mentor) });
        return;
      }

      if (role === 'hod') {
        if (!courseId) throw new AppError(400, 'Assign a course to the HOD');
        const course = await prisma.course.findFirst({
          where: { id: courseId, active: true },
          select: { id: true },
        });
        if (!course) throw new AppError(400, 'Invalid course');
        const hod = await prisma.hodUser.create({
          data: {
            email,
            name: body.name.trim(),
            passwordHash,
            courseId,
            isActive: true,
            mustChangePassword,
          },
          select: hodUserSelect,
        });
        res.status(201).json({ admin: publicFromHod(hod) });
        return;
      }

      if (role === 'chairman') {
        const chairman = await prisma.chairmanUser.create({
          data: {
            email,
            name: body.name.trim(),
            passwordHash,
            isActive: true,
            mustChangePassword,
          },
          select: chairmanUserSelect,
        });
        res.status(201).json({ admin: publicFromChairman(chairman) });
        return;
      }

      if (role === 'admin' || role === 'super_admin') {
        if (role === 'admin') {
          if (!courseId) throw new AppError(400, 'Assign a course to the admin');
          const course = await prisma.course.findFirst({
            where: { id: courseId, active: true },
            select: { id: true },
          });
          if (!course) throw new AppError(400, 'Invalid course');
        }
        const admin = await prisma.adminUser.create({
          data: {
            email,
            name: body.name.trim(),
            passwordHash,
            role,
            courseId: role === 'admin' ? courseId : null,
            isActive: true,
            mustChangePassword,
          },
          select: adminUserSelect,
        });
        res.status(201).json({ admin: publicFromAdminUser(admin) });
        return;
      }

      throw new AppError(400, 'Invalid role');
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
      const actor = await loadPortalActor(req);
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Admin id is required');
      const body = req.body as z.infer<typeof patchAdminSchema>;
      const selfId = req.auth!.sub;

      const target = await loadPortalTargetOrThrow(id);

      if (target.role !== 'mentor' && actor.role !== 'super_admin') {
        throw new AppError(403, 'Only Super Admin can update this account');
      }

      if (body.groupId !== undefined) {
        if (target.role !== 'mentor') {
          throw new AppError(400, 'Only mentors can be assigned to a group');
        }
        if (body.groupId) {
          const group = await assertGroupAvailable(body.groupId, id);
          if (!group.courseId) throw new AppError(400, 'Group must belong to a course');
          await assertMentorGroupSameCourse(target.groupId, body.groupId);
          if (isCourseScopedAdmin(actor) && group.courseId !== actor.courseId) {
            throw new AppError(403, 'Mentors must be assigned to a group in your course');
          }
        }
      }

      if (body.courseId !== undefined) {
        if (target.role !== 'admin' && target.role !== 'hod') {
          throw new AppError(400, 'Only college admins and HODs can be assigned to a course');
        }
        if (actor.role !== 'super_admin') {
          throw new AppError(403, 'Only Super Admin can reassign course');
        }
        if (body.courseId) {
          const course = await prisma.course.findFirst({
            where: { id: body.courseId, active: true },
            select: { id: true },
          });
          if (!course) throw new AppError(400, 'Invalid course');
        }
      }

      let nextEmail: string | undefined;
      if (body.email !== undefined) {
        nextEmail = normalizeEmail(body.email);
        if (nextEmail !== target.email) {
          await assertEmailAvailable(nextEmail, { table: target.kind, id: target.id });
        }
      }

      if (body.isActive === false) {
        if (target.id === selfId) {
          throw new AppError(400, 'You cannot deactivate your own account');
        }
        if (target.role === 'admin' || target.role === 'super_admin') {
          const activeCount = await prisma.adminUser.count({
            where: { isActive: true, role: { in: ['admin', 'super_admin'] } },
          });
          if (target.isActive && activeCount <= 1) {
            throw new AppError(400, 'Cannot deactivate the last active admin');
          }
        }
      }

      const previousGroupId = target.groupId;
      const patchData = {
        ...(body.name != null ? { name: body.name.trim() } : {}),
        ...(nextEmail != null ? { email: nextEmail } : {}),
        ...(body.isActive != null ? { isActive: body.isActive } : {}),
        ...(body.isActive === false ? { sessionVersion: { increment: 1 as const } } : {}),
      };

      if (target.kind === 'mentor') {
        const mentor = await prisma.mentorUser.update({
          where: { id },
          data: {
            ...patchData,
            ...(body.groupId !== undefined ? { groupId: body.groupId } : {}),
          },
          select: mentorUserSelect,
        });
        if (body.isActive === false) {
          await revokePortalSessions({ mentorUserId: id });
        }
        if (body.groupId !== undefined && body.groupId !== previousGroupId) {
          await writeAudit({
            actorId: selfId,
            actorRole: actor.role,
            action: 'mentor.group.reassign',
            entityType: 'MentorUser',
            entityId: id,
            metadata: { fromGroupId: previousGroupId, toGroupId: body.groupId },
          });
        }
        res.json({ admin: publicFromMentor(mentor) });
        return;
      }

      if (target.kind === 'hod') {
        const hod = await prisma.hodUser.update({
          where: { id },
          data: {
            ...patchData,
            ...(body.courseId !== undefined ? { courseId: body.courseId } : {}),
          },
          select: hodUserSelect,
        });
        if (body.isActive === false) {
          await revokePortalSessions({ hodUserId: id });
        }
        res.json({ admin: publicFromHod(hod) });
        return;
      }

      if (target.kind === 'chairman') {
        const chairman = await prisma.chairmanUser.update({
          where: { id },
          data: patchData,
          select: chairmanUserSelect,
        });
        if (body.isActive === false) {
          await revokePortalSessions({ chairmanUserId: id });
        }
        res.json({ admin: publicFromChairman(chairman) });
        return;
      }

      const admin = await prisma.adminUser.update({
        where: { id },
        data: {
          ...patchData,
          ...(body.courseId !== undefined ? { courseId: body.courseId } : {}),
        },
        select: adminUserSelect,
      });
      if (body.isActive === false) {
        await revokeAdminSessions(id);
      }
      res.json({ admin: publicFromAdminUser(admin) });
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
      const actor = await loadPortalActor(req);
      const body = req.body as z.infer<typeof resetPasswordSchema>;
      if (body.password !== body.confirmPassword) {
        throw new AppError(400, 'Passwords do not match');
      }
      const id = req.params.id;
      if (id === req.auth!.sub) {
        throw new AppError(400, 'Change your own password from Profile');
      }
      const target = await loadPortalTargetOrThrow(id);
      if (requiresSuperAdminForTarget(target.role) && actor.role !== 'super_admin') {
        throw new AppError(403, 'Forbidden');
      }
      if (target.role === 'mentor' && target.groupId) {
        await assertMentorGroupInActorScope(req, target.groupId);
      }
      await updatePortalPassword(target.kind, target.id, await bcrypt.hash(body.password, 10), {
        mustChangePassword: body.mustChangePassword ?? true,
      });
      await revokePortalSessions(sessionSubjectForKind(target.kind, target.id));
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
      const actor = await loadPortalActor(req);
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Admin id is required');
      const selfId = req.auth!.sub;
      await verifyActingAdminPassword(
        selfId,
        (req.body as z.infer<typeof confirmPasswordSchema>).password,
      );
      if (id === selfId) throw new AppError(400, 'You cannot delete your own account');

      const target = await loadPortalTargetOrThrow(id);

      if (requiresSuperAdminForTarget(target.role)) {
        if (actor.role !== 'super_admin') throw new AppError(403, 'Forbidden');
      } else if (target.role === 'mentor' && target.groupId) {
        await assertMentorGroupInActorScope(req, target.groupId);
      }

      if (isElevatedAdminRole(target.role)) {
        const adminCount = await prisma.adminUser.count({
          where: { role: { in: ['admin', 'super_admin'] } },
        });
        if (adminCount <= 1) {
          throw new AppError(400, 'Cannot delete the last administrator');
        }
      }

      await writeAudit({
        actorId: selfId,
        actorRole: actor.role,
        action: target.role === 'mentor' ? 'mentor.delete' : 'admin.delete',
        entityType:
          target.kind === 'admin'
            ? 'AdminUser'
            : target.kind === 'mentor'
              ? 'MentorUser'
              : target.kind === 'hod'
                ? 'HodUser'
                : 'ChairmanUser',
        entityId: id,
        metadata: {
          email: target.email,
          name: target.name,
          role: target.role,
          groupId: target.groupId,
          courseId: target.courseId,
        },
      });

      if (target.kind === 'mentor') await prisma.mentorUser.delete({ where: { id } });
      else if (target.kind === 'hod') await prisma.hodUser.delete({ where: { id } });
      else if (target.kind === 'chairman') await prisma.chairmanUser.delete({ where: { id } });
      else await prisma.adminUser.delete({ where: { id } });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

const campusLocationSchema = z.object({
  name: z.string().trim().min(2).max(80),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  sortOrder: z.number().int().optional(),
});

adminRouter.get('/campus-locations', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const locations = await prisma.campusLocationPreset.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    res.json({ locations });
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/campus-locations',
  requireAuth,
  requireSuperAdmin,
  validateBody(campusLocationSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof campusLocationSchema>;
      const location = await prisma.campusLocationPreset.create({
        data: {
          name: body.name,
          latitude: body.latitude,
          longitude: body.longitude,
          sortOrder: body.sortOrder ?? 0,
        },
      });
      res.status(201).json({ location });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.patch(
  '/campus-locations/:id',
  requireAuth,
  requireSuperAdmin,
  validateBody(campusLocationSchema.partial()),
  async (req: AuthedRequest, res, next) => {
    try {
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Location id is required');
      const body = req.body as z.infer<typeof campusLocationSchema>;
      const existing = await prisma.campusLocationPreset.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, 'Location not found');
      const location = await prisma.campusLocationPreset.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.latitude !== undefined ? { latitude: body.latitude } : {}),
          ...(body.longitude !== undefined ? { longitude: body.longitude } : {}),
          ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
        },
      });
      res.json({ location });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.delete(
  '/campus-locations/:id',
  requireAuth,
  requireSuperAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Location id is required');
      const existing = await prisma.campusLocationPreset.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, 'Location not found');
      await prisma.campusLocationPreset.delete({ where: { id } });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);
