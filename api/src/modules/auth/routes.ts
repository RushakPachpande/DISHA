import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { prisma } from '../../lib/prisma.js';
import { isAdminPortalRole, signToken } from '../../lib/jwt.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAuth } from '../../middleware/auth.js';
import {
  clearRefreshCookie,
  createAuthSession,
  readRefreshCookie,
  revokeAdminSessions,
  revokeFamily,
  revokePriorSessionsForLogin,
  revokeSessionById,
  revokeStudentSessions,
  rotateRefreshToken,
  setRefreshCookie,
  shouldKickPriorSessionsOnLogin,
  type RefreshAudience,
} from '../../lib/auth-sessions.js';
import { isValidPhone, normalizeEmail, normalizePhone } from '../../lib/normalize.js';
import { onboardingState, publicStudent, studentPublicInclude } from '../../lib/onboarding.js';
import {
  chairmanAssignment,
  ensureStudentChairmanAssignment,
  resolveChairmanVideo,
} from '../../lib/chairman.js';
import {
  getSettings,
  studentLeaderboardFeatures,
  assertNonAdminLoginsAllowed,
} from '../../lib/settings.js';
import { resolveProgramScopePair } from '../../lib/program-scope.js';
import { writeAudit } from '../../lib/audit.js';
import { loadPortalActor, publicPortalUser } from '../../lib/portal-actor.js';
import { AdminRole } from '../../generated/prisma/client.js';
import { emitSessionKick } from '../../socket/emitter.js';

const registerSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    email: z.string().email(),
    password: z.string().min(8),
    confirmPassword: z.string().min(8),
    phone: z.string().min(10),
    specializationId: z.string().uuid().optional(),
    collegeId: z.string().uuid(),
    courseId: z.string().uuid(),
    agreedToPolicy: z.boolean().optional(),
    hasMedicalCondition: z.boolean(),
    medicalCondition: z.string().max(2000).optional(),
    emergencyContact: z.object({
      name: z.string().trim().min(1).max(120),
      phone: z.string().trim().min(10),
      relationship: z.string().trim().min(1).max(80),
    }),
  })
  .superRefine((data, ctx) => {
    if (data.hasMedicalCondition && (data.medicalCondition?.trim() ?? '').length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Declare your medical condition',
        path: ['medicalCondition'],
      });
    }
    if (!isValidPhone(normalizePhone(data.emergencyContact.phone))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a valid 10-digit emergency contact number',
        path: ['emergencyContact', 'phone'],
      });
    }
  });

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  audience: z.enum(['student', 'admin']),
});

export const authRouter = Router();

function issueStudentToken(student: { id: string; sessionVersion: number }, sessionId: string) {
  return signToken({
    sub: student.id,
    role: 'student',
    sid: sessionId,
    sessionVersion: student.sessionVersion,
    typ: 'student',
  });
}

function issueMentorToken(mentor: { id: string; sessionVersion: number }, sessionId: string) {
  return signToken({
    sub: mentor.id,
    role: 'mentor',
    sid: sessionId,
    sessionVersion: mentor.sessionVersion,
    typ: 'student',
  });
}

function issuePortalToken(
  admin: { id: string; sessionVersion: number; role: AdminRole },
  sessionId: string,
) {
  return signToken({
    sub: admin.id,
    role: admin.role,
    sid: sessionId,
    sessionVersion: admin.sessionVersion,
    typ: 'admin',
  });
}

function portalUserFromAdmin(admin: {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  groupId: string | null;
  courseId?: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  group?: { name: string; code?: string } | null;
  course?: { name: string; collegeId: string; college?: { name: string } | null } | null;
}) {
  return publicPortalUser({
    id: admin.id,
    email: admin.email,
    name: admin.name,
    role: admin.role,
    groupId: admin.groupId,
    groupName: admin.group?.name ?? null,
    groupCode: admin.group?.code ?? null,
    courseId: admin.courseId ?? null,
    collegeId: admin.course?.collegeId ?? null,
    courseName: admin.course?.name ?? null,
    collegeName: admin.course?.college?.name ?? null,
    isActive: admin.isActive,
    mustChangePassword: admin.mustChangePassword,
  });
}

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).optional(),
  newPassword: z.string().min(8),
  confirmPassword: z.string().min(8),
});

authRouter.post('/register', validateBody(registerSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof registerSchema>;
    await resolveProgramScopePair(body.collegeId, body.courseId);
    await assertNonAdminLoginsAllowed(body.courseId);
    if (body.password !== body.confirmPassword) {
      throw new AppError(400, 'Passwords do not match', 'PASSWORD_MISMATCH');
    }
    const settings = await getSettings(body.courseId);
    if (settings.registrationPolicyEnabled && body.agreedToPolicy !== true) {
      throw new AppError(400, 'You must agree to the policy to register');
    }
    const email = normalizeEmail(body.email);
    const phone = normalizePhone(body.phone);
    if (!isValidPhone(phone)) {
      throw new AppError(400, 'Enter a valid 10-digit mobile number', 'INVALID_PHONE');
    }

    const specCount = await prisma.specialization.count({
      where: { courseId: body.courseId, active: true },
    });
    const spec = body.specializationId
      ? await prisma.specialization.findFirst({
          where: { id: body.specializationId, active: true, courseId: body.courseId },
        })
      : null;
    if (specCount > 0 && !spec) throw new AppError(400, 'Select a valid specialization');
    if (specCount === 0 && body.specializationId) {
      throw new AppError(400, 'Select a valid specialization');
    }
    const college = await prisma.college.findFirst({
      where: { id: body.collegeId, active: true },
    });
    if (!college) throw new AppError(400, 'Select a valid college');

    const existingEmail = await prisma.student.findUnique({ where: { email } });
    if (existingEmail)
      throw new AppError(409, 'An account with this email already exists', 'DUPLICATE_EMAIL');
    const existingPhone = await prisma.student.findUnique({ where: { phone } });
    if (existingPhone) {
      throw new AppError(
        409,
        'An account with this phone number already exists',
        'DUPLICATE_PHONE',
      );
    }

    const firstName = body.firstName.trim();
    const lastName = body.lastName.trim();
    const fullName = `${firstName} ${lastName}`.trim();
    const medicalCondition = body.hasMedicalCondition ? (body.medicalCondition ?? '').trim() : null;
    const emergencyContactPhone = normalizePhone(body.emergencyContact.phone);
    const resolved = await resolveChairmanVideo(firstName, body.courseId);

    const student = await prisma.student.create({
      data: {
        email,
        phone,
        firstName,
        lastName,
        fullName,
        specializationId: spec?.id ?? null,
        collegeId: college.id,
        courseId: body.courseId,
        passwordHash: await bcrypt.hash(body.password, 10),
        medicalCondition,
        emergencyContactName: body.emergencyContact.name.trim(),
        emergencyContactPhone,
        emergencyContactRelationship: body.emergencyContact.relationship.trim(),
        ...chairmanAssignment(resolved),
      },
      include: studentPublicInclude,
    });

    const updated = await prisma.student.update({
      where: { id: student.id },
      data: { lastLoginAt: new Date() },
      include: studentPublicInclude,
    });
    const { session, rawRefresh } = await createAuthSession({
      studentId: updated.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    const token = issueStudentToken(updated, session.id);
    setRefreshCookie(res, rawRefresh, 'student');
    const onboarding = await onboardingState(updated);
    const features = studentLeaderboardFeatures(await getSettings(body.courseId));
    res.status(201).json({
      token,
      user: publicStudent(updated),
      onboarding,
      features,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const normalized = normalizeEmail(email);
    const student = await prisma.student.findUnique({
      where: { email: normalized },
      include: studentPublicInclude,
    });
    if (student) {
      if (!student.isActive) throw new AppError(401, 'Invalid email or password');
      const ok = await bcrypt.compare(password, student.passwordHash);
      if (!ok) throw new AppError(401, 'Invalid email or password');
      if (!student.courseId) throw new AppError(400, 'Student program is not configured');
      await assertNonAdminLoginsAllowed(student.courseId);

      const kick = await shouldKickPriorSessionsOnLogin('student', student.courseId);
      if (kick) await revokePriorSessionsForLogin({ studentId: student.id });
      const updated = await prisma.student.update({
        where: { id: student.id },
        data: {
          lastLoginAt: new Date(),
          ...(kick ? { sessionVersion: { increment: 1 } } : {}),
        },
        include: studentPublicInclude,
      });
      const { session, rawRefresh } = await createAuthSession({
        studentId: updated.id,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      const token = issueStudentToken(updated, session.id);
      setRefreshCookie(res, rawRefresh, 'student');
      const assigned = await ensureStudentChairmanAssignment(updated);
      res.json({
        token,
        user: publicStudent(assigned),
        onboarding: await onboardingState(assigned),
        features: studentLeaderboardFeatures(await getSettings(student.courseId)),
      });
      return;
    }

    const mentor = await prisma.adminUser.findUnique({
      where: { email: normalized },
      include: { group: { select: { name: true, code: true, courseId: true } } },
    });
    if (!mentor || !mentor.isActive || mentor.role !== 'mentor') {
      throw new AppError(401, 'Invalid email or password');
    }
    const mentorOk = await bcrypt.compare(password, mentor.passwordHash);
    if (!mentorOk) throw new AppError(401, 'Invalid email or password');
    if (!mentor.group?.courseId) throw new AppError(400, 'Mentor group program is not configured');
    await assertNonAdminLoginsAllowed(mentor.group.courseId);

    const kick = await shouldKickPriorSessionsOnLogin('mentor', mentor.group.courseId);
    if (kick) await revokePriorSessionsForLogin({ adminUserId: mentor.id });
    const updatedMentor = await prisma.adminUser.update({
      where: { id: mentor.id },
      data: {
        lastLoginAt: new Date(),
        ...(kick ? { sessionVersion: { increment: 1 } } : {}),
      },
      include: { group: { select: { name: true, code: true, courseId: true } } },
    });
    const mentorSession = await createAuthSession({
      adminUserId: updatedMentor.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    setRefreshCookie(res, mentorSession.rawRefresh, 'student');
    await writeAudit({
      actorId: updatedMentor.id,
      actorRole: updatedMentor.role,
      action: 'login',
      entityType: 'AdminUser',
      entityId: updatedMentor.id,
    });
    res.json({
      token: issueMentorToken(updatedMentor, mentorSession.session.id),
      user: portalUserFromAdmin(updatedMentor),
      features: studentLeaderboardFeatures(await getSettings(mentor.group!.courseId!)),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/admin/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const admin = await prisma.adminUser.findUnique({
      where: { email: normalizeEmail(email) },
    });
    if (!admin || !admin.isActive) throw new AppError(401, 'Invalid email or password');
    if (admin.role === 'mentor') {
      throw new AppError(401, 'Mentors sign in on the student portal');
    }
    const ok = await bcrypt.compare(password, admin.passwordHash);
    if (!ok) throw new AppError(401, 'Invalid email or password');

    // Course-scoped portal roles follow program multi-device policy; global roles stay multi-device.
    const kick =
      admin.role === 'admin' || admin.role === 'hod'
        ? await shouldKickPriorSessionsOnLogin('admin', admin.courseId)
        : false;
    if (kick) await revokePriorSessionsForLogin({ adminUserId: admin.id });
    const updated = await prisma.adminUser.update({
      where: { id: admin.id },
      data: {
        lastLoginAt: new Date(),
        ...(kick ? { sessionVersion: { increment: 1 } } : {}),
      },
      include: {
        group: { select: { name: true, code: true } },
        course: { select: { name: true, collegeId: true, college: { select: { name: true } } } },
      },
    });
    const { session, rawRefresh } = await createAuthSession({
      adminUserId: updated.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    const token = issuePortalToken(updated, session.id);
    setRefreshCookie(res, rawRefresh, 'admin');
    await writeAudit({
      actorId: updated.id,
      actorRole: updated.role,
      action: 'login',
      entityType: 'AdminUser',
      entityId: updated.id,
    });
    res.json({
      token,
      user: portalUserFromAdmin(updated),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', validateBody(refreshSchema), async (req, res, next) => {
  try {
    const audience = (req.body as { audience: RefreshAudience }).audience;
    const raw = readRefreshCookie(req.cookies, audience);
    if (!raw) return res.status(204).end();

    let rotated;
    try {
      rotated = await rotateRefreshToken(raw);
    } catch (err) {
      if (err instanceof Error && err.message === 'REUSE') {
        clearRefreshCookie(res, audience);
        throw new AppError(401, 'Session was compromised. Please sign in again.', 'REFRESH_REUSE');
      }
      throw err;
    }
    if (!rotated) {
      clearRefreshCookie(res, audience);
      return res.status(204).end();
    }

    setRefreshCookie(res, rotated.rawRefresh, audience);

    if (audience === 'student' && rotated.session.studentId) {
      const student = await prisma.student.findUnique({
        where: { id: rotated.session.studentId },
        include: studentPublicInclude,
      });
      if (!student || !student.isActive) {
        clearRefreshCookie(res, audience);
        return res.status(204).end();
      }
      if (!student.courseId) {
        clearRefreshCookie(res, audience);
        return res.status(204).end();
      }
      try {
        await assertNonAdminLoginsAllowed(student.courseId);
      } catch (err) {
        await revokeSessionById(rotated.session.id);
        clearRefreshCookie(res, audience);
        throw err;
      }
      const token = issueStudentToken(student, rotated.session.id);
      const assigned = await ensureStudentChairmanAssignment(student);
      return res.json({
        token,
        user: publicStudent(assigned),
        onboarding: await onboardingState(assigned),
        features: studentLeaderboardFeatures(await getSettings(student.courseId)),
      });
    }

    if (audience === 'student' && rotated.session.adminUserId) {
      const mentor = await prisma.adminUser.findUnique({
        where: { id: rotated.session.adminUserId },
        include: { group: { select: { name: true, code: true, courseId: true } } },
      });
      if (!mentor || !mentor.isActive || mentor.role !== 'mentor') {
        clearRefreshCookie(res, audience);
        return res.status(204).end();
      }
      if (!mentor.group?.courseId) {
        clearRefreshCookie(res, audience);
        return res.status(204).end();
      }
      try {
        await assertNonAdminLoginsAllowed(mentor.group.courseId);
      } catch (err) {
        await revokeSessionById(rotated.session.id);
        clearRefreshCookie(res, audience);
        throw err;
      }
      return res.json({
        token: issueMentorToken(mentor, rotated.session.id),
        user: portalUserFromAdmin(mentor),
        features: studentLeaderboardFeatures(await getSettings(mentor.group.courseId)),
      });
    }

    if (audience === 'admin' && rotated.session.adminUserId) {
      const admin = await prisma.adminUser.findUnique({
        where: { id: rotated.session.adminUserId },
        include: {
          group: { select: { name: true, code: true } },
          course: { select: { name: true, collegeId: true, college: { select: { name: true } } } },
        },
      });
      if (!admin || !admin.isActive || !isAdminPortalRole(admin.role)) {
        clearRefreshCookie(res, audience);
        return res.status(204).end();
      }
      const token = issuePortalToken(admin, rotated.session.id);
      return res.json({
        token,
        user: portalUserFromAdmin(admin),
      });
    }

    clearRefreshCookie(res, audience);
    return res.status(204).end();
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const audience: RefreshAudience = req.auth?.typ === 'admin' ? 'admin' : 'student';
    const raw = readRefreshCookie(req.cookies, audience);
    if (raw) {
      try {
        const rotated = await rotateRefreshToken(raw);
        if (rotated) await revokeFamily(rotated.session.familyId);
      } catch {
        // ignore
      }
    }
    if (req.auth?.sid) {
      await prisma.authSession.updateMany({
        where: { id: req.auth.sid, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      emitSessionKick(req.auth.sub, { reason: 'logout', sessionId: req.auth.sid });
    }
    clearRefreshCookie(res, audience);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post(
  '/password',
  requireAuth,
  validateBody(changePasswordSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof changePasswordSchema>;
      if (body.newPassword !== body.confirmPassword) {
        throw new AppError(400, 'Passwords do not match');
      }
      const role = req.auth!.role;
      if (role === 'student') {
        const student = await prisma.student.findUnique({ where: { id: req.auth!.sub } });
        if (!student || !student.isActive) throw new AppError(401, 'Unauthorized');
        if (!student.mustChangePassword) {
          if (!body.currentPassword) throw new AppError(400, 'Current password is required');
          const ok = await bcrypt.compare(body.currentPassword, student.passwordHash);
          if (!ok) throw new AppError(400, 'Current password is incorrect');
        }
        if (await bcrypt.compare(body.newPassword, student.passwordHash)) {
          throw new AppError(400, 'New password must be different from the current password');
        }
        const updated = await prisma.student.update({
          where: { id: student.id },
          data: {
            passwordHash: await bcrypt.hash(body.newPassword, 10),
            mustChangePassword: false,
            sessionVersion: { increment: 1 },
          },
          include: studentPublicInclude,
        });
        await revokeStudentSessions(student.id);
        emitSessionKick(student.id, { reason: 'password_changed' });
        const { session, rawRefresh } = await createAuthSession({
          studentId: updated.id,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        });
        setRefreshCookie(res, rawRefresh, 'student');
        res.json({
          token: issueStudentToken(updated, session.id),
          user: publicStudent(updated),
          onboarding: await onboardingState(updated),
          features: studentLeaderboardFeatures(await getSettings(updated.courseId!)),
        });
        return;
      }

      const admin = await prisma.adminUser.findUnique({
        where: { id: req.auth!.sub },
        include: { group: { select: { name: true, code: true, courseId: true } } },
      });
      if (!admin || !admin.isActive) throw new AppError(401, 'Unauthorized');
      if (!admin.mustChangePassword) {
        if (!body.currentPassword) throw new AppError(400, 'Current password is required');
        const ok = await bcrypt.compare(body.currentPassword, admin.passwordHash);
        if (!ok) throw new AppError(400, 'Current password is incorrect');
      }
      if (await bcrypt.compare(body.newPassword, admin.passwordHash)) {
        throw new AppError(400, 'New password must be different from the current password');
      }
      const updated = await prisma.adminUser.update({
        where: { id: admin.id },
        data: {
          passwordHash: await bcrypt.hash(body.newPassword, 10),
          mustChangePassword: false,
          sessionVersion: { increment: 1 },
        },
        include: {
          group: { select: { name: true, code: true } },
          course: { select: { name: true, collegeId: true, college: { select: { name: true } } } },
        },
      });
      await revokeAdminSessions(admin.id);
      emitSessionKick(admin.id, { reason: 'password_changed' });
      const audience: RefreshAudience = role === 'mentor' ? 'student' : 'admin';
      const created = await createAuthSession({
        adminUserId: updated.id,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      setRefreshCookie(res, created.rawRefresh, audience);
      const token =
        role === 'mentor'
          ? issueMentorToken(updated, created.session.id)
          : issuePortalToken(updated, created.session.id);
      res.json({ token, user: portalUserFromAdmin(updated) });
    } catch (err) {
      next(err);
    }
  },
);

authRouter.get('/me', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.auth?.role === 'mentor' || req.auth?.typ === 'admin') {
      const actor = await loadPortalActor(req);
      if (req.auth?.role === 'mentor') {
        const group = actor.groupId
          ? await prisma.group.findUnique({
              where: { id: actor.groupId },
              select: { courseId: true },
            })
          : null;
        const courseId = group?.courseId;
        return res.json({
          user: publicPortalUser(actor),
          features: courseId ? studentLeaderboardFeatures(await getSettings(courseId)) : null,
        });
      }
      return res.json({ user: publicPortalUser(actor) });
    }
    const student = await prisma.student.findUnique({
      where: { id: req.auth!.sub },
      include: studentPublicInclude,
    });
    if (!student) throw new AppError(401, 'Unauthorized');
    const assigned = await ensureStudentChairmanAssignment(student);
    const courseId = student.courseId;
    res.json({
      user: publicStudent(assigned),
      onboarding: await onboardingState(assigned),
      features: courseId ? studentLeaderboardFeatures(await getSettings(courseId)) : null,
    });
  } catch (err) {
    next(err);
  }
});
