import { Router, type Request } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import multer from 'multer';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { excelOrCsvRejectedMessage } from '../../lib/user-facing-error.js';
import { validateBody } from '../../middleware/validate.js';
import {
  AuthedRequest,
  requireAdmin,
  requireAuth,
  requireStaffOrHod,
  requireStaffOrChairman,
  requireStudent,
} from '../../middleware/auth.js';
import { loadPortalActor } from '../../lib/portal-actor.js';
import {
  courseHasSpecializations,
  isStudentProfileComplete,
  onboardingState,
  publicStudent,
  studentPublicInclude,
} from '../../lib/onboarding.js';
import {
  assertSpecializationForCourse,
  resolveBulkProgramAssignment,
  resolveStudentProgramAssignment,
} from '../../lib/student-program-assignment.js';
import { revokeStudentSessions } from '../../lib/auth-sessions.js';
import {
  importCollegeEmails,
  parseCollegeEmailImportFile,
} from '../../lib/college-email-import.js';
import {
  assertChairmanFilename,
  assertChairmanVideoUrl,
  chairmanAssignment,
  chairmanPlaybackForStudent,
  ensureStudentChairmanAssignment,
  mappingNameFromStudent,
  resolveChairmanVideo,
} from '../../lib/chairman.js';
import { getSettings, loadProgramWindow } from '../../lib/settings.js';
import { signMediaToken } from '../../lib/jwt.js';
import {
  dailyGroup,
  dailyIndividual,
  invalidateOverallIndividualCache,
  overallIndividual,
} from '../../lib/leaderboard.js';
import { studentAttendanceContext, hasTodayAttendanceMarked } from '../../lib/attendance.js';
import { resolveDailyQuizId, resolveStudentTodayQuizId } from '../../lib/resolve-quiz.js';
import { reflectionWindow, resolveStudentTodayReflectionId } from '../../lib/resolve-reflection.js';
import {
  isAttemptComplete,
  resolveStudentTodayAssessmentId,
} from '../../lib/assessment-lifecycle.js';
import { isValidPhone, normalizeEmail, normalizePhone } from '../../lib/normalize.js';
import { buildGroupScoreHistory, buildStudentScoreHistory } from '../../lib/score-history.js';
import { realStudentWhere } from '../../lib/real-student.js';
import { writeAudit } from '../../lib/audit.js';
import { verifyActingAdminPassword } from '../../lib/verify-admin-password.js';
import { CHAIRMAN_MODULE_ENABLED } from '../../lib/chairman-module.js';
import { requireProgramScope, studentWhere, type ScopedRequest } from '../../lib/program-scope.js';
import { emitInvalidate, emitSessionKick } from '../../socket/emitter.js';

const profileSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
    specializationId: z.string().uuid().optional(),
    collegeId: z.string().uuid(),
  })
  .refine((v) => Boolean((v.firstName && v.lastName) || v.fullName), {
    message: 'Enter your name',
  });

const groupSchema = z.object({
  groupId: z.string().uuid(),
});

const STUDENT_SORT = [
  'name',
  'email',
  'phone',
  'specialization',
  'college',
  'group',
  'video',
  'status',
  'registered',
] as const;

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const name = file.originalname.toLowerCase();
    const ok =
      name.endsWith('.xlsx') ||
      name.endsWith('.csv') ||
      file.mimetype.includes('spreadsheet') ||
      file.mimetype === 'text/csv' ||
      file.mimetype === 'application/vnd.ms-excel';
    if (!ok) {
      cb(new AppError(400, excelOrCsvRejectedMessage(file.originalname)));
      return;
    }
    cb(null, true);
  },
});

const resetPasswordSchema = z.object({
  password: z.string().min(8),
  confirmPassword: z.string().min(8),
  mustChangePassword: z.boolean().optional().default(true),
});

function studentListWhere(req: Request) {
  const q = String(req.query.q ?? '').trim();
  const groupId = typeof req.query.groupId === 'string' ? req.query.groupId : undefined;
  return {
    ...(q
      ? {
          OR: [
            { email: { contains: q, mode: 'insensitive' as const } },
            { fullName: { contains: q, mode: 'insensitive' as const } },
            { phone: { contains: q } },
          ],
        }
      : {}),
    ...(groupId ? { groupId } : {}),
  };
}

async function scopedStudentListWhere(req: AuthedRequest) {
  const actor = await loadPortalActor(req);
  const base = studentListWhere(req);
  if (actor.role === 'mentor') {
    if (!actor.groupId) throw new AppError(403, 'No group is assigned to this mentor account');
    return { ...base, groupId: actor.groupId, isGhost: false };
  }
  if (
    actor.role === 'admin' ||
    actor.role === 'super_admin' ||
    actor.role === 'chairman' ||
    actor.role === 'hod'
  ) {
    const scope = (req as ScopedRequest).programScope;
    if (scope) return { ...base, ...studentWhere(scope) };
  }
  return base;
}

async function assertMentorCanViewStudent(req: AuthedRequest, studentId: string) {
  const actor = await loadPortalActor(req);
  if (actor.role !== 'mentor') return;
  if (!actor.groupId) throw new AppError(403, 'No group is assigned to this mentor account');
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: { groupId: true, isGhost: true },
  });
  if (!student || student.isGhost || student.groupId !== actor.groupId) {
    throw new AppError(403, 'You can only view students in your assigned group');
  }
}

function studentListOrderBy(sortBy: string, sortDir: 'asc' | 'desc') {
  switch (sortBy) {
    case 'name':
      return { fullName: sortDir };
    case 'email':
      return { email: sortDir };
    case 'phone':
      return { phone: sortDir };
    case 'status':
      return { isActive: sortDir };
    case 'group':
      return { group: { name: sortDir } };
    case 'specialization':
      return { specialization: { name: sortDir } };
    case 'college':
      return { college: { name: sortDir } };
    case 'video':
      return [{ chairmanVideoFilename: sortDir }, { chairmanVideoUrl: sortDir }];
    case 'registered':
      return { createdAt: sortDir };
    default:
      return { createdAt: 'desc' as const };
  }
}

export const studentsRouter = Router();

studentsRouter.get('/me', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const student = await prisma.student.findUnique({
      where: { id: req.auth!.sub },
      include: studentPublicInclude,
    });
    if (!student) throw new AppError(404, 'Student not found');
    const assigned = await ensureStudentChairmanAssignment(student);
    const programWindow = student.courseId
      ? await loadProgramWindow(student.courseId)
      : { start: null, end: null };
    res.json({
      user: publicStudent(assigned),
      onboarding: await onboardingState(assigned),
      programWindow,
    });
  } catch (err) {
    next(err);
  }
});

studentsRouter.put(
  '/me',
  requireAuth,
  requireStudent,
  validateBody(profileSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const {
        firstName,
        lastName,
        fullName: bodyFullName,
        specializationId,
        collegeId,
      } = req.body as z.infer<typeof profileSchema>;

      const existing = await prisma.student.findUnique({
        where: { id: req.auth!.sub },
        select: { courseId: true, collegeId: true },
      });
      if (!existing) throw new AppError(404, 'Student not found');
      if (!existing.courseId) throw new AppError(400, 'Student program is not configured');
      if (collegeId !== existing.collegeId) {
        throw new AppError(400, 'College does not match your program');
      }
      const specsRequired = await courseHasSpecializations(existing.courseId);
      if (specsRequired) {
        if (!specializationId) throw new AppError(400, 'Select a valid specialization');
        await assertSpecializationForCourse(specializationId, existing.courseId);
      } else if (specializationId) {
        throw new AppError(400, 'Select a valid specialization');
      }

      const givenName = firstName?.trim() ?? '';
      const familyName = lastName?.trim() ?? '';
      const fullName =
        givenName && familyName ? `${givenName} ${familyName}` : (bodyFullName ?? '').trim();
      const mappingName =
        givenName || mappingNameFromStudent({ firstName: givenName || null, fullName });
      const resolved = await resolveChairmanVideo(mappingName);
      const student = await prisma.student.update({
        where: { id: req.auth!.sub },
        data: {
          ...(givenName ? { firstName: givenName } : {}),
          ...(familyName ? { lastName: familyName } : {}),
          fullName,
          ...(specializationId ? { specializationId } : {}),
          collegeId: existing.collegeId,
          ...chairmanAssignment(resolved),
        },
        include: studentPublicInclude,
      });
      res.json({ user: publicStudent(student), onboarding: await onboardingState(student) });
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.get(
  '/me/dashboard',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const student = await prisma.student.findUnique({
        where: { id: req.auth!.sub },
        include: {
          specialization: true,
          college: true,
          group: {
            include: {
              students: {
                where: realStudentWhere,
                select: { id: true, fullName: true },
                orderBy: { fullName: 'asc' },
              },
            },
          },
        },
      });
      if (!student) throw new AppError(404, 'Student not found');
      if (!student.courseId) throw new AppError(400, 'Student program is not configured');
      const assigned = await ensureStudentChairmanAssignment(student);

      const attendanceCtx = await studentAttendanceContext(assigned.id);

      const studentTodayQuizId = await resolveStudentTodayQuizId(student.courseId);
      const todayQuiz = studentTodayQuizId
        ? await prisma.quiz.findUnique({
            where: { id: studentTodayQuizId },
            include: {
              attempts: {
                where: { studentId: student.id },
                orderBy: { createdAt: 'desc' },
              },
            },
          })
        : null;

      const studentTodayAssessmentId = await resolveStudentTodayAssessmentId(student.courseId);
      const todayAssessment = studentTodayAssessmentId
        ? await prisma.assessment.findUnique({
            where: { id: studentTodayAssessmentId },
            include: {
              attempts: {
                where: { studentId: student.id },
                take: 1,
                include: { responses: { select: { questionId: true, answeredYes: true } } },
              },
              questions: { where: { active: true }, select: { id: true } },
              _count: { select: { questions: { where: { active: true } } } },
            },
          })
        : null;

      const studentTodayReflectionId = await resolveStudentTodayReflectionId(student.courseId);
      const todayReflection = studentTodayReflectionId
        ? await prisma.reflection.findUnique({
            where: { id: studentTodayReflectionId },
            include: {
              questions: { select: { id: true } },
              submissions: {
                where: { studentId: student.id },
                take: 1,
                select: { id: true, submittedAt: true, completedAt: true },
              },
            },
          })
        : null;

      const rankQuizId = await resolveDailyQuizId(
        student.courseId,
        studentTodayQuizId ?? undefined,
      );
      const settings = await getSettings(student.courseId);
      let individualRank: number | null = null;
      let groupRank: number | null = null;
      if (rankQuizId && settings.studentLeaderboardEnabled) {
        const rankQuiz = await prisma.quiz.findUnique({ where: { id: rankQuizId } });
        if (rankQuiz?.dailyLeaderboardVisible) {
          const ind = await dailyIndividual(rankQuizId);
          individualRank = ind.find((r) => r.studentId === student.id)?.rank ?? null;
        }
        if (
          settings.studentGroupLeaderboardEnabled &&
          rankQuiz?.dailyGroupLeaderboardVisible &&
          student.groupId
        ) {
          const grp = await dailyGroup(rankQuizId);
          groupRank = grp.find((r) => r.groupId === student.groupId)?.rank ?? null;
        }
      }

      const [overallRows, visibleActivityScores] = await Promise.all([
        overallIndividual(student.courseId),
        prisma.individualActivityScore.findMany({
          where: {
            studentId: student.id,
            activity: {
              courseId: student.courseId,
              type: { in: ['individual', 'both'] },
              visibleToStudents: true,
            },
          },
          include: {
            activity: {
              select: { id: true, name: true, maxMarks: true, activityDate: true },
            },
          },
          orderBy: { activity: { activityDate: 'asc' } },
        }),
      ]);
      const overallRow = overallRows.find((r) => r.studentId === student.id);
      const performance = {
        quizPoints: overallRow?.quizPoints ?? 0,
        activityPoints: overallRow?.activityPoints ?? 0,
        total: overallRow?.score ?? 0,
        overallRank: overallRow?.rank ?? null,
        activities: visibleActivityScores.map((s) => ({
          id: s.activity.id,
          name: s.activity.name,
          marks: s.marks,
          maxMarks: s.activity.maxMarks,
        })),
      };

      const programWindow = await loadProgramWindow(student.courseId);

      const scopedGroup =
        assigned.group && assigned.group.courseId === student.courseId ? assigned.group : null;

      res.json({
        student: publicStudent(assigned),
        onboarding: await onboardingState(assigned),
        programWindow,
        group: scopedGroup
          ? {
              id: scopedGroup.id,
              name: scopedGroup.name,
              code: scopedGroup.code,
              capacity: scopedGroup.capacity,
              memberCount: scopedGroup.students.length,
              members: scopedGroup.students.map((member) => ({
                id: member.id,
                fullName: member.fullName,
              })),
            }
          : null,
        attendance: attendanceCtx.session
          ? {
              sessionId: attendanceCtx.session.id,
              name: attendanceCtx.session.name,
              startsAt: attendanceCtx.session.startsAt,
              endsAt: attendanceCtx.session.endsAt,
              status: attendanceCtx.status,
              active: attendanceCtx.session.active,
              markMode: attendanceCtx.markMode,
            }
          : null,
        quiz: todayQuiz
          ? {
              id: todayQuiz.id,
              name: todayQuiz.name,
              startsAt: todayQuiz.startsAt,
              endsAt: todayQuiz.endsAt,
              durationSeconds: todayQuiz.durationSeconds,
              requireAttendance: todayQuiz.requireAttendance,
              requireGeofence: todayQuiz.requireGeofence,
              scoreVisible: todayQuiz.scoreVisible,
              attempt:
                todayQuiz.attempts.find((a) => a.isAuthoritative) ?? todayQuiz.attempts[0] ?? null,
            }
          : null,
        assessment: todayAssessment
          ? {
              id: todayAssessment.id,
              name: todayAssessment.name,
              type: todayAssessment.type,
              startsAt: todayAssessment.startsAt,
              endsAt: todayAssessment.endsAt,
              durationSeconds: todayAssessment.durationSeconds,
              requireAttendance: todayAssessment.requireAttendance,
              resultVisible: todayAssessment.resultVisible,
              questionCount: todayAssessment._count.questions,
              attempt: todayAssessment.attempts[0]
                ? {
                    id: todayAssessment.attempts[0].id,
                    status: todayAssessment.attempts[0].status,
                    submittedAt: todayAssessment.attempts[0].submittedAt,
                    complete:
                      todayAssessment.attempts[0].status !== 'in_progress' &&
                      isAttemptComplete(
                        todayAssessment.questions,
                        todayAssessment.attempts[0].responses,
                      ),
                  }
                : null,
            }
          : null,
        reflection: todayReflection
          ? {
              id: todayReflection.id,
              title: todayReflection.title,
              startsAt: todayReflection.startsAt,
              endsAt: todayReflection.endsAt,
              status: todayReflection.status,
              window: reflectionWindow(todayReflection),
              questionCount: todayReflection.questions.length,
              submitted: Boolean(todayReflection.submissions[0]?.completedAt),
              completed: Boolean(todayReflection.submissions[0]?.completedAt),
              submittedAt: todayReflection.submissions[0]?.submittedAt ?? null,
            }
          : null,
        attendanceMarkedToday: await hasTodayAttendanceMarked(student.id),
        ranks: { individualRank, groupRank },
        performance,
      });
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.get(
  '/me/history',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const history = await buildStudentScoreHistory(req.auth!.sub);
      res.json(history);
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.get(
  '/me/group-history',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const student = await prisma.student.findUnique({
        where: { id: req.auth!.sub },
        select: { groupId: true },
      });
      if (!student) throw new AppError(404, 'Student not found');
      if (!student.groupId) throw new AppError(404, 'You are not assigned to a group');
      const history = await buildGroupScoreHistory(student.groupId);
      res.json(history);
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.get(
  '/me/group',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const student = await prisma.student.findUnique({
        where: { id: req.auth!.sub },
        include: { group: true },
      });
      if (!student) throw new AppError(404, 'Student not found');
      if (!student.group) return res.json({ group: null });
      const memberCount = await prisma.student.count({
        where: { groupId: student.group.id, ...realStudentWhere },
      });
      res.json({
        group: {
          id: student.group.id,
          name: student.group.name,
          code: student.group.code,
          capacity: student.group.capacity,
          memberCount,
          locked: student.groupSelectionLocked,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.post(
  '/me/group-selection',
  requireAuth,
  requireStudent,
  validateBody(groupSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const { groupId } = req.body as z.infer<typeof groupSchema>;
      const student = await prisma.student.findUnique({ where: { id: req.auth!.sub } });
      if (!student) throw new AppError(404, 'Student not found');
      if (!(await isStudentProfileComplete(student))) {
        throw new AppError(400, 'Complete your profile first', 'PROFILE_INCOMPLETE');
      }
      if (!student.courseId) throw new AppError(400, 'Student program is not configured');
      const assigned = await ensureStudentChairmanAssignment(student);
      const settings = await getSettings(student.courseId);
      if (
        CHAIRMAN_MODULE_ENABLED &&
        settings.chairmanVideoEnabled &&
        !assigned.chairmanVideoViewed
      ) {
        throw new AppError(400, 'Watch the chairman welcome video first', 'CHAIRMAN_REQUIRED');
      }
      if (assigned.groupSelectionLocked && assigned.groupId) {
        const locked = await prisma.student.findUnique({
          where: { id: student.id },
          include: studentPublicInclude,
        });
        if (!locked) throw new AppError(404, 'Student not found');
        throw new AppError(
          409,
          'Your group selection is confirmed and cannot be changed',
          'GROUP_LOCKED',
          {
            user: publicStudent(locked),
            onboarding: await onboardingState(locked),
          },
        );
      }

      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM groups WHERE id = ${groupId} FOR UPDATE`;
        const group = await tx.group.findFirst({
          where: { id: groupId, active: true, courseId: student.courseId },
        });
        if (!group) throw new AppError(404, 'Group not found');
        const count = await tx.student.count({ where: { groupId, ...realStudentWhere } });
        if (count >= group.capacity) {
          throw new AppError(
            409,
            `This group has reached its maximum capacity of ${group.capacity} students. Please select another group.`,
            'GROUP_FULL',
          );
        }
        await tx.student.update({
          where: { id: student.id },
          data: {
            groupId,
            groupSelectionLocked: true,
            groupSelectedAt: new Date(),
          },
        });
      });

      const updated = await prisma.student.findUnique({
        where: { id: student.id },
        include: studentPublicInclude,
      });
      res.json({
        user: publicStudent(updated!),
        onboarding: await onboardingState(updated!),
        message: `Congratulations! You are now a member of ${updated!.group?.name}.`,
      });
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.get(
  '/me/chairman-video',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const student = await prisma.student.findUnique({ where: { id: req.auth!.sub } });
      if (!student) throw new AppError(404, 'Student not found');
      const assigned = await ensureStudentChairmanAssignment(student);
      const settings = await getSettings(student.courseId!);
      const playback = chairmanPlaybackForStudent(assigned);
      const mediaToken =
        playback?.mode === 'file' && assigned.chairmanVideoFilename
          ? signMediaToken({ sub: assigned.id, filename: assigned.chairmanVideoFilename })
          : null;
      res.json({
        enabled: settings.chairmanVideoEnabled,
        viewed: assigned.chairmanVideoViewed,
        playbackEnded: assigned.chairmanVideoPlaybackEnded,
        filename: assigned.chairmanVideoFilename,
        playback,
        mediaToken,
        url: playback?.mode === 'file' ? playback.url : null,
      });
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.post(
  '/me/chairman-video/progress',
  requireAuth,
  requireStudent,
  validateBody(z.object({ ended: z.literal(true) })),
  async (req: AuthedRequest, res, next) => {
    try {
      const student = await prisma.student.update({
        where: { id: req.auth!.sub },
        data: { chairmanVideoPlaybackEnded: true },
        include: studentPublicInclude,
      });
      res.json({
        playbackEnded: student.chairmanVideoPlaybackEnded,
        user: publicStudent(student),
        onboarding: await onboardingState(student),
      });
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.post(
  '/me/chairman-video/complete',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const existing = await prisma.student.findUnique({ where: { id: req.auth!.sub } });
      if (!existing) throw new AppError(404, 'Student not found');
      const assigned = await ensureStudentChairmanAssignment(existing);
      const playback = chairmanPlaybackForStudent(assigned);
      if (!playback) {
        throw new AppError(400, 'A welcome video is not available yet. Please try again.');
      }
      if (
        (playback.mode === 'file' || playback.mode === 'direct') &&
        !assigned.chairmanVideoPlaybackEnded
      ) {
        throw new AppError(400, 'Watch the full video to continue');
      }
      const student = await prisma.student.update({
        where: { id: assigned.id },
        data: { chairmanVideoViewed: true },
        include: studentPublicInclude,
      });
      res.json({ user: publicStudent(student), onboarding: await onboardingState(student) });
    } catch (err) {
      next(err);
    }
  },
);

// --- admin student management ---
studentsRouter.get(
  '/',
  requireAuth,
  requireStaffOrHod,
  requireProgramScope(),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20)));
      const sortBy = STUDENT_SORT.includes(req.query.sortBy as (typeof STUDENT_SORT)[number])
        ? String(req.query.sortBy)
        : '';
      const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
      const where = await scopedStudentListWhere(req);
      const [total, rows] = await Promise.all([
        prisma.student.count({ where }),
        prisma.student.findMany({
          where,
          include: studentPublicInclude,
          orderBy: studentListOrderBy(sortBy, sortDir),
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      res.json({
        total,
        page,
        pageSize,
        students: rows.map((s) => ({ ...publicStudent(s), createdAt: s.createdAt.toISOString() })),
      });
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.get(
  '/ids',
  requireAuth,
  requireStaffOrHod,
  requireProgramScope(),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const where = await scopedStudentListWhere(req);
      const rows = await prisma.student.findMany({ where, select: { id: true } });
      res.json({ ids: rows.map((r) => r.id), total: rows.length });
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.get(
  '/college-email/sample.xlsx',
  requireAuth,
  requireAdmin,
  async (_req, res, next) => {
    try {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('College emails');
      sheet.columns = [
        { header: 'email', key: 'email', width: 32 },
        { header: 'collegeEmail', key: 'collegeEmail', width: 36 },
      ];
      sheet.addRow({ email: 'student@example.com', collegeEmail: 'student@college.edu' });
      sheet.getRow(1).font = { bold: true };
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', 'attachment; filename="college-email-sample.xlsx"');
      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.post(
  '/college-email/import',
  requireAuth,
  requireAdmin,
  importUpload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) throw new AppError(400, 'Excel or CSV file is required');
      const parsedMode = z.enum(['overwrite', 'unassigned']).safeParse(req.body?.mode);
      if (!parsedMode.success) throw new AppError(400, 'Choose Overwrite or Pass');
      const rows = await parseCollegeEmailImportFile(req.file);
      if (rows.length === 0) throw new AppError(400, 'No rows found in the import');
      const result = await importCollegeEmails({ mode: parsedMode.data, rows });
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.post(
  '/:id/password',
  requireAuth,
  requireAdmin,
  validateBody(resetPasswordSchema),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof resetPasswordSchema>;
      if (body.password !== body.confirmPassword) {
        throw new AppError(400, 'Passwords do not match');
      }
      const student = await prisma.student.findUnique({ where: { id: req.params.id } });
      if (!student) throw new AppError(404, 'Student not found');
      await prisma.student.update({
        where: { id: student.id },
        data: {
          passwordHash: await bcrypt.hash(body.password, 10),
          mustChangePassword: body.mustChangePassword ?? true,
          sessionVersion: { increment: 1 },
        },
      });
      await revokeStudentSessions(student.id);
      emitSessionKick(student.id, { reason: 'password_changed' });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.delete(
  '/:id',
  requireAuth,
  requireAdmin,
  validateBody(z.object({ password: z.string().min(1) })),
  async (req: AuthedRequest, res, next) => {
    try {
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Student id is required');
      await verifyActingAdminPassword(req.auth!.sub, req.body.password as string);
      const student = await prisma.student.findUnique({ where: { id } });
      if (!student) throw new AppError(404, 'Student not found');
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'student.delete',
        entityType: 'Student',
        entityId: id,
        metadata: {
          email: student.email,
          fullName: student.fullName,
          groupId: student.groupId,
        },
      });
      await prisma.student.delete({ where: { id } });
      if (student.courseId) {
        emitInvalidate(
          { courseId: student.courseId },
          {
            tags: ['students', 'groups', 'dashboard', 'leaderboards'],
            courseId: student.courseId,
            ids: [id],
          },
        );
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.get(
  '/:id/history',
  requireAuth,
  requireStaffOrChairman,
  async (req: AuthedRequest, res, next) => {
    try {
      await assertMentorCanViewStudent(req, req.params.id);
      const history = await buildStudentScoreHistory(req.params.id, {
        revealScores: true,
        includeHiddenActivities: true,
      });
      res.json(history);
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.get(
  '/:id',
  requireAuth,
  requireStaffOrHod,
  async (req: AuthedRequest, res, next) => {
    try {
      await assertMentorCanViewStudent(req, req.params.id);
      const student = await prisma.student.findUnique({
        where: { id: req.params.id },
        include: {
          specialization: true,
          college: true,
          course: true,
          group: true,
          attendanceRecords: { include: { session: true } },
          attempts: { include: { quiz: true }, orderBy: { startedAt: 'desc' } },
          assessmentAttempts: {
            include: { assessment: { select: { id: true, name: true, type: true } } },
            orderBy: { startedAt: 'desc' },
          },
        },
      });
      if (!student) throw new AppError(404, 'Student not found');
      const sessions = await prisma.attendanceSession.findMany({
        where: student.courseId ? { courseId: student.courseId } : undefined,
        orderBy: [{ date: 'desc' }, { startsAt: 'desc' }],
        select: { id: true, name: true, date: true, startsAt: true, endsAt: true },
      });
      const recordBySession = new Map(
        student.attendanceRecords.map((record) => [record.sessionId, record]),
      );
      res.json({
        student: {
          ...publicStudent(student),
          attendanceRecords: student.attendanceRecords,
          attempts: student.attempts,
          assessmentAttempts: student.assessmentAttempts,
        },
        attendanceSessions: sessions.map((session) => {
          const record = recordBySession.get(session.id);
          return {
            id: session.id,
            name: session.name,
            date: session.date,
            startsAt: session.startsAt,
            endsAt: session.endsAt,
            status: record?.status ?? null,
            source: record?.source ?? null,
            scannedAt: record?.scannedAt ?? null,
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  },
);

const adminPatchSchema = z
  .object({
    isActive: z.boolean().optional(),
    groupId: z.string().uuid().nullable().optional(),
    password: z.string().min(8).optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
    email: z.string().email().optional(),
    phone: z.string().min(10).optional(),
    specializationId: z.string().uuid().nullable().optional(),
    collegeId: z.string().uuid().nullable().optional(),
    courseId: z.string().uuid().nullable().optional(),
    chairmanVideoFilename: z.string().trim().min(1).nullable().optional(),
    chairmanVideoUrl: z.string().trim().min(1).max(2000).nullable().optional(),
    chairmanVideoViewed: z.boolean().optional(),
    medicalCondition: z.string().trim().max(2000).nullable().optional(),
    collegeEmail: z.union([z.string().email(), z.literal(''), z.null()]).optional(),
    reResolveVideo: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.isActive !== undefined ||
      v.groupId !== undefined ||
      v.password !== undefined ||
      v.fullName !== undefined ||
      v.email !== undefined ||
      v.phone !== undefined ||
      v.specializationId !== undefined ||
      v.collegeId !== undefined ||
      v.courseId !== undefined ||
      v.chairmanVideoFilename !== undefined ||
      v.chairmanVideoUrl !== undefined ||
      v.chairmanVideoViewed !== undefined ||
      v.medicalCondition !== undefined ||
      v.collegeEmail !== undefined ||
      v.reResolveVideo === true,
    { message: 'No fields to update' },
  );

const bulkUpdateSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1).max(2000),
    groupId: z.string().uuid().nullable().optional(),
    specializationId: z.string().uuid().nullable().optional(),
    collegeId: z.string().uuid().nullable().optional(),
    courseId: z.string().uuid().nullable().optional(),
    isActive: z.boolean().optional(),
    chairmanVideoFilename: z.string().trim().min(1).nullable().optional(),
    chairmanVideoUrl: z.string().trim().min(1).max(2000).nullable().optional(),
    chairmanVideoViewed: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.groupId !== undefined ||
      v.specializationId !== undefined ||
      v.collegeId !== undefined ||
      v.courseId !== undefined ||
      v.isActive !== undefined ||
      v.chairmanVideoFilename !== undefined ||
      v.chairmanVideoUrl !== undefined ||
      v.chairmanVideoViewed !== undefined,
    { message: 'At least one field is required' },
  );

function videoAssignmentFromBody(body: {
  chairmanVideoFilename?: string | null;
  chairmanVideoUrl?: string | null;
}): Pick<AdminStudentPatch, 'chairmanVideoFilename' | 'chairmanVideoUrl'> {
  if (body.chairmanVideoUrl) {
    return {
      chairmanVideoFilename: null,
      chairmanVideoUrl: assertChairmanVideoUrl(body.chairmanVideoUrl),
    };
  }
  if (body.chairmanVideoFilename) {
    return {
      chairmanVideoFilename: assertChairmanFilename(body.chairmanVideoFilename),
      chairmanVideoUrl: null,
    };
  }
  return { chairmanVideoFilename: null, chairmanVideoUrl: null };
}

type AdminStudentPatch = {
  isActive?: boolean;
  firstName?: string | null;
  lastName?: string | null;
  fullName?: string;
  email?: string;
  phone?: string;
  specializationId?: string | null;
  collegeId?: string | null;
  courseId?: string | null;
  chairmanVideoFilename?: string | null;
  chairmanVideoUrl?: string | null;
  chairmanVideoViewed?: boolean;
  chairmanVideoPlaybackEnded?: boolean;
  medicalCondition?: string | null;
  collegeEmail?: string | null;
  passwordHash?: string;
  sessionVersion?: { increment: number };
  groupId?: string | null;
  groupSelectionLocked?: boolean;
  groupSelectedAt?: Date | null;
};

async function buildAdminStudentPatch(
  student: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    fullName: string | null;
    collegeId: string | null;
    courseId: string | null;
    specializationId: string | null;
    groupId: string | null;
  },
  body: z.infer<typeof adminPatchSchema>,
): Promise<AdminStudentPatch> {
  const data: AdminStudentPatch = {};
  const programPatch = await resolveStudentProgramAssignment(student, {
    collegeId: body.collegeId,
    courseId: body.courseId,
    specializationId: body.specializationId,
    groupId: body.groupId,
  });
  Object.assign(data, programPatch);

  const effectiveCourseId = data.courseId !== undefined ? data.courseId : student.courseId;

  if (body.isActive !== undefined) data.isActive = body.isActive;
  if (body.fullName !== undefined) {
    data.fullName = body.fullName;
    const composed =
      student.firstName && student.lastName
        ? `${student.firstName} ${student.lastName}`.trim()
        : student.fullName;
    if (body.fullName.trim() !== (composed ?? '').trim()) {
      data.firstName = null;
      data.lastName = null;
    }
  }
  if (body.email !== undefined) {
    const email = normalizeEmail(body.email);
    const clash = await prisma.student.findFirst({ where: { email, id: { not: student.id } } });
    if (clash)
      throw new AppError(409, 'An account with this email already exists', 'DUPLICATE_EMAIL');
    data.email = email;
  }
  if (body.phone !== undefined) {
    const phone = normalizePhone(body.phone);
    if (!isValidPhone(phone))
      throw new AppError(400, 'Enter a valid 10-digit mobile number', 'INVALID_PHONE');
    const clash = await prisma.student.findFirst({ where: { phone, id: { not: student.id } } });
    if (clash)
      throw new AppError(
        409,
        'An account with this phone number already exists',
        'DUPLICATE_PHONE',
      );
    data.phone = phone;
  }
  if (body.specializationId !== undefined) {
    if (body.specializationId) {
      await assertSpecializationForCourse(body.specializationId, effectiveCourseId);
    }
    data.specializationId = body.specializationId;
  }
  if (body.reResolveVideo) {
    const mappingName = mappingNameFromStudent({
      firstName: data.firstName !== undefined ? data.firstName : student.firstName,
      fullName: data.fullName ?? student.fullName,
    });
    if (!mappingName) throw new AppError(400, 'Full name is required to resolve a video');
    const resolved = await resolveChairmanVideo(mappingName);
    Object.assign(data, chairmanAssignment(resolved));
    data.chairmanVideoPlaybackEnded = false;
  } else if (body.chairmanVideoFilename !== undefined || body.chairmanVideoUrl !== undefined) {
    Object.assign(data, videoAssignmentFromBody(body));
    data.chairmanVideoPlaybackEnded = false;
  }
  if (body.chairmanVideoViewed !== undefined) {
    data.chairmanVideoViewed = body.chairmanVideoViewed;
    if (body.chairmanVideoViewed === false) data.chairmanVideoPlaybackEnded = false;
  }
  if (body.medicalCondition !== undefined) {
    const trimmed = body.medicalCondition?.trim() ?? '';
    data.medicalCondition = trimmed.length > 0 ? trimmed : null;
  }
  if (body.collegeEmail !== undefined) {
    const raw = body.collegeEmail?.trim() ?? '';
    const collegeEmail = raw ? normalizeEmail(raw) : null;
    if (collegeEmail) {
      const clash = await prisma.student.findFirst({
        where: { collegeEmail, id: { not: student.id } },
      });
      if (clash) throw new AppError(409, 'College email is already assigned to another student');
    }
    data.collegeEmail = collegeEmail;
  }
  if (body.password) {
    data.passwordHash = await bcrypt.hash(body.password, 10);
    data.sessionVersion = { increment: 1 };
  }
  return data;
}

studentsRouter.post(
  '/bulk-update',
  requireAuth,
  requireAdmin,
  validateBody(bulkUpdateSchema),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof bulkUpdateSchema>;
      const ids = [...new Set(body.ids)];

      const existing = await prisma.student.findMany({
        where: { id: { in: ids } },
        select: { id: true, groupId: true },
      });
      if (existing.length !== ids.length) {
        throw new AppError(404, 'One or more students were not found');
      }

      if (body.specializationId) {
        await assertSpecializationForCourse(body.specializationId, body.courseId ?? undefined);
      }

      if (body.collegeId) {
        const college = await prisma.college.findFirst({
          where: { id: body.collegeId, active: true },
        });
        if (!college) throw new AppError(400, 'Select a valid college');
      }

      const programPatch = await resolveBulkProgramAssignment({
        collegeId: body.collegeId,
        courseId: body.courseId,
      });

      const videoPatch =
        body.chairmanVideoFilename === undefined && body.chairmanVideoUrl === undefined
          ? undefined
          : videoAssignmentFromBody(body);

      const updated = await prisma.$transaction(async (tx) => {
        if (body.groupId) {
          await tx.$queryRaw`SELECT id FROM groups WHERE id = ${body.groupId} FOR UPDATE`;
          const group = await tx.group.findFirst({ where: { id: body.groupId, active: true } });
          if (!group) throw new AppError(404, 'Group not found');
          const alreadyIn = existing.filter((s) => s.groupId === body.groupId).length;
          const incoming = existing.length - alreadyIn;
          const currentCount = await tx.student.count({
            where: { groupId: body.groupId, ...realStudentWhere },
          });
          if (currentCount + incoming > group.capacity) {
            throw new AppError(409, 'Target group is at capacity', 'GROUP_FULL');
          }
        }

        const data: AdminStudentPatch = { ...programPatch };
        if (body.isActive !== undefined) data.isActive = body.isActive;
        if (body.specializationId !== undefined) data.specializationId = body.specializationId;
        if (videoPatch) {
          data.chairmanVideoFilename = videoPatch.chairmanVideoFilename;
          data.chairmanVideoUrl = videoPatch.chairmanVideoUrl;
          data.chairmanVideoPlaybackEnded = false;
        }
        if (body.chairmanVideoViewed !== undefined) {
          data.chairmanVideoViewed = body.chairmanVideoViewed;
          if (body.chairmanVideoViewed === false) data.chairmanVideoPlaybackEnded = false;
        }
        if (body.groupId) {
          data.groupId = body.groupId;
          data.groupSelectionLocked = true;
          data.groupSelectedAt = new Date();
        } else if (body.groupId === null) {
          data.groupId = null;
          data.groupSelectionLocked = false;
          data.groupSelectedAt = null;
        }

        const result = await tx.student.updateMany({
          where: { id: { in: ids } },
          data,
        });
        return result.count;
      });

      if (
        body.groupId !== undefined ||
        body.courseId !== undefined ||
        body.collegeId !== undefined
      ) {
        invalidateOverallIndividualCache();
      }

      const courseIds = [
        ...new Set(
          (
            await prisma.student.findMany({
              where: { id: { in: ids } },
              select: { courseId: true },
            })
          )
            .map((s) => s.courseId)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      for (const courseId of courseIds) {
        emitInvalidate(
          { courseId },
          { tags: ['students', 'groups', 'dashboard', 'leaderboards'], courseId, ids },
        );
      }
      for (const studentId of ids) {
        emitInvalidate(
          { userId: studentId },
          { tags: ['students', 'dashboard'], ids: [studentId] },
        );
      }

      res.json({ updated });
    } catch (err) {
      next(err);
    }
  },
);

studentsRouter.patch(
  '/:id',
  requireAuth,
  requireAdmin,
  validateBody(adminPatchSchema),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof adminPatchSchema>;
      const student = await prisma.student.findUnique({ where: { id: req.params.id } });
      if (!student) throw new AppError(404, 'Student not found');

      const data = await buildAdminStudentPatch(student, body);
      const { groupId } = body;
      const effectiveCourseId = data.courseId !== undefined ? data.courseId : student.courseId;

      if (groupId) {
        if (effectiveCourseId) {
          const scopedGroup = await prisma.group.findFirst({
            where: { id: groupId, active: true, courseId: effectiveCourseId },
          });
          if (!scopedGroup) throw new AppError(400, 'Group does not belong to the selected course');
        }
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM groups WHERE id = ${groupId} FOR UPDATE`;
          const group = await tx.group.findFirst({ where: { id: groupId, active: true } });
          if (!group) throw new AppError(404, 'Group not found');
          const count = await tx.student.count({
            where: { groupId, id: { not: student.id }, ...realStudentWhere },
          });
          if (count >= group.capacity) {
            throw new AppError(409, 'Target group is at capacity', 'GROUP_FULL');
          }
          await tx.student.update({
            where: { id: student.id },
            data: {
              ...data,
              groupId,
              groupSelectionLocked: true,
              groupSelectedAt: new Date(),
            },
          });
        });
      } else {
        await prisma.student.update({
          where: { id: student.id },
          data: {
            ...data,
            ...(groupId === null
              ? { groupId: null, groupSelectionLocked: false, groupSelectedAt: null }
              : {}),
          },
        });
      }

      if (groupId !== undefined && groupId !== student.groupId) invalidateOverallIndividualCache();
      if (data.courseId !== undefined && data.courseId !== student.courseId) {
        if (student.courseId) invalidateOverallIndividualCache(student.courseId);
        if (data.courseId) invalidateOverallIndividualCache(data.courseId);
      }

      const updated = await prisma.student.findUnique({
        where: { id: student.id },
        include: studentPublicInclude,
      });
      const courseId = updated?.courseId ?? student.courseId;
      if (courseId) {
        emitInvalidate(
          { courseId, userId: student.id },
          {
            tags: ['students', 'groups', 'dashboard', 'leaderboards'],
            courseId,
            ids: [student.id],
          },
        );
      }
      res.json({ student: publicStudent(updated!) });
    } catch (err) {
      next(err);
    }
  },
);
