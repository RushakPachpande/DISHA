import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { prisma } from '../../lib/prisma.js';
import { signToken } from '../../lib/jwt.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAuth } from '../../middleware/auth.js';
import {
  clearRefreshCookie,
  createAuthSession,
  readRefreshCookie,
  revokeFamily,
  rotateRefreshToken,
  setRefreshCookie,
  type RefreshAudience,
} from '../../lib/auth-sessions.js';
import { isValidPhone, normalizeEmail, normalizePhone } from '../../lib/normalize.js';
import { onboardingState, publicStudent } from '../../lib/onboarding.js';
import { chairmanAssignment, ensureStudentChairmanAssignment, resolveChairmanVideo } from '../../lib/chairman.js';
import { getSettings, studentLeaderboardFeatures } from '../../lib/settings.js';
import { writeAudit } from '../../lib/audit.js';
import { loadPortalActor, publicPortalUser } from '../../lib/portal-actor.js';
import { AdminRole } from '../../generated/prisma/client.js';

const registerSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    email: z.string().email(),
    password: z.string().min(8),
    confirmPassword: z.string().min(8),
    phone: z.string().min(10),
    specializationId: z.string().uuid(),
    collegeId: z.string().uuid(),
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

function issueStudentToken(
  student: { id: string; sessionVersion: number },
  sessionId: string,
) {
  return signToken({
    sub: student.id,
    role: 'student',
    sid: sessionId,
    sessionVersion: student.sessionVersion,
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

authRouter.post('/register', validateBody(registerSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof registerSchema>;
    if (body.password !== body.confirmPassword) {
      throw new AppError(400, 'Passwords do not match', 'PASSWORD_MISMATCH');
    }
    const settings = await getSettings();
    if (settings.registrationPolicyEnabled && body.agreedToPolicy !== true) {
      throw new AppError(400, 'You must agree to the policy to register');
    }
    const email = normalizeEmail(body.email);
    const phone = normalizePhone(body.phone);
    if (!isValidPhone(phone)) {
      throw new AppError(400, 'Enter a valid 10-digit mobile number', 'INVALID_PHONE');
    }

    const spec = await prisma.specialization.findFirst({
      where: { id: body.specializationId, active: true },
    });
    if (!spec) throw new AppError(400, 'Select a valid specialization');
    const college = await prisma.college.findFirst({
      where: { id: body.collegeId, active: true },
    });
    if (!college) throw new AppError(400, 'Select a valid college');

    const existingEmail = await prisma.student.findUnique({ where: { email } });
    if (existingEmail) throw new AppError(409, 'An account with this email already exists', 'DUPLICATE_EMAIL');
    const existingPhone = await prisma.student.findUnique({ where: { phone } });
    if (existingPhone) {
      throw new AppError(409, 'An account with this phone number already exists', 'DUPLICATE_PHONE');
    }

    const firstName = body.firstName.trim();
    const lastName = body.lastName.trim();
    const fullName = `${firstName} ${lastName}`.trim();
    const medicalCondition = body.hasMedicalCondition ? (body.medicalCondition ?? '').trim() : null;
    const emergencyContactPhone = normalizePhone(body.emergencyContact.phone);
    const resolved = await resolveChairmanVideo(firstName);

    const student = await prisma.student.create({
      data: {
        email,
        phone,
        firstName,
        lastName,
        fullName,
        specializationId: spec.id,
        collegeId: college.id,
        passwordHash: await bcrypt.hash(body.password, 10),
        medicalCondition,
        emergencyContactName: body.emergencyContact.name.trim(),
        emergencyContactPhone,
        emergencyContactRelationship: body.emergencyContact.relationship.trim(),
        ...chairmanAssignment(resolved),
      },
      include: { specialization: true, college: true, group: true },
    });

    const updated = await prisma.student.update({
      where: { id: student.id },
      data: { sessionVersion: { increment: 1 }, lastLoginAt: new Date() },
      include: { specialization: true, college: true, group: true },
    });
    const { session, rawRefresh } = await createAuthSession({
      studentId: updated.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    const token = issueStudentToken(updated, session.id);
    setRefreshCookie(res, rawRefresh, 'student');
    const onboarding = await onboardingState(updated);
    const features = studentLeaderboardFeatures(await getSettings());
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
    const student = await prisma.student.findUnique({
      where: { email: normalizeEmail(email) },
      include: { specialization: true, college: true, group: true },
    });
    if (!student || !student.isActive) throw new AppError(401, 'Invalid email or password');
    const ok = await bcrypt.compare(password, student.passwordHash);
    if (!ok) throw new AppError(401, 'Invalid email or password');

    const updated = await prisma.student.update({
      where: { id: student.id },
      data: { sessionVersion: { increment: 1 }, lastLoginAt: new Date() },
      include: { specialization: true, college: true, group: true },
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
      features: studentLeaderboardFeatures(await getSettings()),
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
    const ok = await bcrypt.compare(password, admin.passwordHash);
    if (!ok) throw new AppError(401, 'Invalid email or password');

    const updated = await prisma.adminUser.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date() },
      include: { group: { select: { name: true } } },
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
      user: publicPortalUser({
        id: updated.id,
        email: updated.email,
        name: updated.name,
        role: updated.role,
        groupId: updated.groupId,
        groupName: updated.group?.name ?? null,
        isActive: updated.isActive,
      }),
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
        include: { specialization: true, college: true, group: true },
      });
      if (!student || !student.isActive) {
        clearRefreshCookie(res, audience);
        return res.status(204).end();
      }
      const token = issueStudentToken(student, rotated.session.id);
      const assigned = await ensureStudentChairmanAssignment(student);
      return res.json({
        token,
        user: publicStudent(assigned),
        onboarding: await onboardingState(assigned),
        features: studentLeaderboardFeatures(await getSettings()),
      });
    }

    if (audience === 'admin' && rotated.session.adminUserId) {
      const admin = await prisma.adminUser.findUnique({
        where: { id: rotated.session.adminUserId },
        include: { group: { select: { name: true } } },
      });
      if (!admin || !admin.isActive) {
        clearRefreshCookie(res, audience);
        return res.status(204).end();
      }
      const token = issuePortalToken(admin, rotated.session.id);
      return res.json({
        token,
        user: publicPortalUser({
          id: admin.id,
          email: admin.email,
          name: admin.name,
          role: admin.role,
          groupId: admin.groupId,
          groupName: admin.group?.name ?? null,
          isActive: admin.isActive,
        }),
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
    }
    clearRefreshCookie(res, audience);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.auth?.typ === 'admin') {
      const actor = await loadPortalActor(req);
      return res.json({ user: publicPortalUser(actor) });
    }
    const student = await prisma.student.findUnique({
      where: { id: req.auth!.sub },
      include: { specialization: true, college: true, group: true },
    });
    if (!student) throw new AppError(401, 'Unauthorized');
    const assigned = await ensureStudentChairmanAssignment(student);
    res.json({
      user: publicStudent(assigned),
      onboarding: await onboardingState(assigned),
      features: studentLeaderboardFeatures(await getSettings()),
    });
  } catch (err) {
    next(err);
  }
});
