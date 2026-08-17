import { Router, type Request } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireStudent } from '../../middleware/auth.js';
import { onboardingState, publicStudent } from '../../lib/onboarding.js';
import {
  assertChairmanFilename,
  assertChairmanVideoUrl,
  chairmanAssignment,
  chairmanPlaybackForStudent,
  ensureStudentChairmanAssignment,
  mappingNameFromStudent,
  resolveChairmanVideo,
} from '../../lib/chairman.js';
import { getSettings } from '../../lib/settings.js';
import { signMediaToken } from '../../lib/jwt.js';
import { dailyGroup, dailyIndividual, overallIndividual } from '../../lib/leaderboard.js';
import { studentAttendanceContext, hasTodayAttendanceMarked } from '../../lib/attendance.js';
import { resolveDailyQuizId, resolveStudentTodayQuizId } from '../../lib/resolve-quiz.js';
import { isValidPhone, normalizeEmail, normalizePhone } from '../../lib/normalize.js';
import { istYmd } from '../../lib/ist-date.js';

const profileSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
    specializationId: z.string().uuid(),
  })
  .refine((v) => Boolean((v.firstName && v.lastName) || v.fullName), {
    message: 'Enter your name',
  });

const groupSchema = z.object({
  groupId: z.string().uuid(),
});

const STUDENT_SORT = ['name', 'email', 'phone', 'specialization', 'group', 'video', 'status'] as const;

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
    case 'video':
      return [{ chairmanVideoFilename: sortDir }, { chairmanVideoUrl: sortDir }];
    default:
      return { createdAt: 'desc' as const };
  }
}

export const studentsRouter = Router();

studentsRouter.get('/me', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const student = await prisma.student.findUnique({
      where: { id: req.auth!.sub },
      include: { specialization: true, group: true },
    });
    if (!student) throw new AppError(404, 'Student not found');
    const assigned = await ensureStudentChairmanAssignment(student);
    res.json({ user: publicStudent(assigned), onboarding: await onboardingState(assigned) });
  } catch (err) {
    next(err);
  }
});

studentsRouter.put('/me', requireAuth, requireStudent, validateBody(profileSchema), async (req: AuthedRequest, res, next) => {
  try {
    const { firstName, lastName, fullName: bodyFullName, specializationId } = req.body as z.infer<
      typeof profileSchema
    >;
    const spec = await prisma.specialization.findFirst({
      where: { id: specializationId, active: true },
    });
    if (!spec) throw new AppError(400, 'Select a valid specialization');

    const givenName = firstName?.trim() ?? '';
    const familyName = lastName?.trim() ?? '';
    const fullName = givenName && familyName ? `${givenName} ${familyName}` : (bodyFullName ?? '').trim();
    const mappingName = givenName || mappingNameFromStudent({ firstName: givenName || null, fullName });
    const resolved = await resolveChairmanVideo(mappingName);
    const student = await prisma.student.update({
      where: { id: req.auth!.sub },
      data: {
        ...(givenName ? { firstName: givenName } : {}),
        ...(familyName ? { lastName: familyName } : {}),
        fullName,
        specializationId,
        ...chairmanAssignment(resolved),
      },
      include: { specialization: true, group: true },
    });
    res.json({ user: publicStudent(student), onboarding: await onboardingState(student) });
  } catch (err) {
    next(err);
  }
});

studentsRouter.get('/me/dashboard', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const student = await prisma.student.findUnique({
      where: { id: req.auth!.sub },
      include: { specialization: true, group: { include: { students: { select: { id: true } } } } },
    });
    if (!student) throw new AppError(404, 'Student not found');
    const assigned = await ensureStudentChairmanAssignment(student);

    const attendanceCtx = await studentAttendanceContext(assigned.id);

    const studentTodayQuizId = await resolveStudentTodayQuizId();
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

    const rankQuizId = await resolveDailyQuizId(studentTodayQuizId ?? undefined);
    let individualRank: number | null = null;
    let groupRank: number | null = null;
    if (rankQuizId) {
      const rankQuiz = await prisma.quiz.findUnique({ where: { id: rankQuizId } });
      if (rankQuiz?.dailyLeaderboardVisible) {
        const ind = await dailyIndividual(rankQuizId);
        individualRank = ind.find((r) => r.studentId === student.id)?.rank ?? null;
      }
      if (rankQuiz?.dailyGroupLeaderboardVisible && student.groupId) {
        const grp = await dailyGroup(rankQuizId);
        groupRank = grp.find((r) => r.groupId === student.groupId)?.rank ?? null;
      }
    }

    const [overallRows, visibleActivityScores] = await Promise.all([
      overallIndividual(),
      prisma.individualActivityScore.findMany({
        where: {
          studentId: student.id,
          activity: {
            type: 'individual',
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

    res.json({
      student: publicStudent(assigned),
      onboarding: await onboardingState(assigned),
      group: assigned.group
        ? {
            id: assigned.group.id,
            name: assigned.group.name,
            code: assigned.group.code,
            capacity: assigned.group.capacity,
            memberCount: assigned.group.students.length,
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
          }
        : null,
      quiz: todayQuiz
        ? {
            id: todayQuiz.id,
            name: todayQuiz.name,
            startsAt: todayQuiz.startsAt,
            endsAt: todayQuiz.endsAt,
            durationSeconds: todayQuiz.durationSeconds,
            scoreVisible: todayQuiz.scoreVisible,
            attempt: todayQuiz.attempts.find((a) => a.isAuthoritative) ?? todayQuiz.attempts[0] ?? null,
          }
        : null,
      attendanceMarkedToday: await hasTodayAttendanceMarked(student.id),
      ranks: { individualRank, groupRank },
      performance,
    });
  } catch (err) {
    next(err);
  }
});

studentsRouter.get('/me/history', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const studentId = req.auth!.sub;
    const student = await prisma.student.findUnique({
      where: { id: studentId },
      select: { groupId: true },
    });
    if (!student) throw new AppError(404, 'Student not found');

    const [attempts, individualScores, groupScores] = await Promise.all([
      prisma.quizAttempt.findMany({
        where: {
          studentId,
          isAuthoritative: true,
          status: { in: ['submitted', 'auto_submitted', 'in_progress'] },
        },
        include: { quiz: true },
        orderBy: { startedAt: 'desc' },
      }),
      prisma.individualActivityScore.findMany({
        where: {
          studentId,
          activity: { type: 'individual', visibleToStudents: true },
        },
        include: {
          activity: {
            select: {
              id: true,
              name: true,
              maxMarks: true,
              activityDate: true,
              countsForLeaderboard: true,
              visibleToStudents: true,
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      student.groupId
        ? prisma.groupActivityScore.findMany({
            where: {
              groupId: student.groupId,
              activity: { type: 'group', visibleToStudents: true },
            },
            include: {
              activity: {
                select: {
                  id: true,
                  name: true,
                  maxMarks: true,
                  activityDate: true,
                  countsForLeaderboard: true,
                  visibleToStudents: true,
                },
              },
              group: { select: { id: true, name: true, code: true } },
            },
            orderBy: { updatedAt: 'desc' },
          })
        : Promise.resolve([]),
    ]);

    const quizEntries = attempts.map((a) => {
      const occurredAt = a.submittedAt ?? a.startedAt;
      const scoreHidden = !a.quiz.scoreVisible;
      return {
        id: `quiz:${a.id}`,
        kind: 'quiz' as const,
        title: a.quiz.name,
        marks: scoreHidden ? null : a.score,
        maxMarks: a.maxScore,
        scoreHidden,
        countsForLeaderboard: true,
        status: a.status,
        occurredAt,
        recordedAt: a.submittedAt ?? a.updatedAt,
        activityDate: istYmd(a.quiz.scheduledDate),
        groupName: null as string | null,
      };
    });

    const individualEntries = individualScores.map((s) => ({
      id: `activity:${s.id}`,
      kind: 'individual_activity' as const,
      title: s.activity.name,
      marks: s.marks,
      maxMarks: s.activity.maxMarks,
      scoreHidden: false,
      countsForLeaderboard: s.activity.countsForLeaderboard,
      status: null as string | null,
      occurredAt: s.updatedAt,
      recordedAt: s.updatedAt,
      activityDate: istYmd(s.activity.activityDate),
      groupName: null as string | null,
      remarks: s.remarks,
    }));

    const groupEntries = groupScores.map((s) => ({
      id: `group-activity:${s.id}`,
      kind: 'group_activity' as const,
      title: s.activity.name,
      marks: s.marks,
      maxMarks: s.activity.maxMarks,
      scoreHidden: false,
      countsForLeaderboard: s.activity.countsForLeaderboard,
      status: null as string | null,
      occurredAt: s.updatedAt,
      recordedAt: s.updatedAt,
      activityDate: istYmd(s.activity.activityDate),
      groupName: s.group.name,
      remarks: s.remarks,
    }));

    const entries = [...quizEntries, ...individualEntries, ...groupEntries].sort(
      (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
    );

    const quizPoints = quizEntries.reduce(
      (sum, e) => sum + (e.scoreHidden || e.marks == null ? 0 : e.marks),
      0,
    );
    const activityPoints = individualEntries
      .filter((e) => e.countsForLeaderboard)
      .reduce((sum, e) => sum + (e.marks ?? 0), 0);

    res.json({
      summary: {
        quizPoints,
        activityPoints,
        total: quizPoints + activityPoints,
      },
      attempts: attempts.map((a) => ({
        id: a.id,
        quizId: a.quizId,
        quizName: a.quiz.name,
        scheduledDate: istYmd(a.quiz.scheduledDate),
        status: a.status,
        score: a.quiz.scoreVisible ? a.score : null,
        maxScore: a.maxScore,
        startedAt: a.startedAt,
        submittedAt: a.submittedAt,
        scoreHidden: !a.quiz.scoreVisible,
      })),
      activities: individualEntries.map((e) => ({
        id: e.id.replace(/^activity:/, ''),
        name: e.title,
        marks: e.marks,
        maxMarks: e.maxMarks,
        activityDate: e.activityDate,
        recordedAt: e.recordedAt,
        countsForLeaderboard: e.countsForLeaderboard,
        remarks: e.remarks ?? null,
      })),
      groupActivities: groupEntries.map((e) => ({
        id: e.id.replace(/^group-activity:/, ''),
        name: e.title,
        marks: e.marks,
        maxMarks: e.maxMarks,
        activityDate: e.activityDate,
        recordedAt: e.recordedAt,
        countsForLeaderboard: e.countsForLeaderboard,
        groupName: e.groupName,
        remarks: e.remarks ?? null,
      })),
      entries,
    });
  } catch (err) {
    next(err);
  }
});

studentsRouter.get('/me/group', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const student = await prisma.student.findUnique({
      where: { id: req.auth!.sub },
      include: { group: true },
    });
    if (!student) throw new AppError(404, 'Student not found');
    if (!student.group) return res.json({ group: null });
    const memberCount = await prisma.student.count({ where: { groupId: student.group.id } });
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
});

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
      if (!student.fullName || !student.specializationId) {
        throw new AppError(400, 'Complete your profile first', 'PROFILE_INCOMPLETE');
      }
      const assigned = await ensureStudentChairmanAssignment(student);
      const settings = await getSettings();
      if (settings.chairmanVideoEnabled && !assigned.chairmanVideoViewed) {
        throw new AppError(400, 'Watch the chairman welcome video first', 'CHAIRMAN_REQUIRED');
      }
      if (assigned.groupSelectionLocked && assigned.groupId) {
        throw new AppError(409, 'Your group selection is confirmed and cannot be changed', 'GROUP_LOCKED');
      }

      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM groups WHERE id = ${groupId} FOR UPDATE`;
        const group = await tx.group.findFirst({ where: { id: groupId, active: true } });
        if (!group) throw new AppError(404, 'Group not found');
        const count = await tx.student.count({ where: { groupId } });
        if (count >= group.capacity) {
          throw new AppError(409, `This group has reached its maximum capacity of ${group.capacity} students. Please select another group.`, 'GROUP_FULL');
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
        include: { specialization: true, group: true },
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

studentsRouter.get('/me/chairman-video', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const student = await prisma.student.findUnique({ where: { id: req.auth!.sub } });
    if (!student) throw new AppError(404, 'Student not found');
    const assigned = await ensureStudentChairmanAssignment(student);
    const settings = await getSettings();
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
});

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
        include: { specialization: true, group: true },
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

studentsRouter.post('/me/chairman-video/complete', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.student.findUnique({ where: { id: req.auth!.sub } });
    if (!existing) throw new AppError(404, 'Student not found');
    const assigned = await ensureStudentChairmanAssignment(existing);
    const playback = chairmanPlaybackForStudent(assigned);
    if (!playback) {
      throw new AppError(400, 'A welcome video is not available yet. Please try again.');
    }
    if ((playback.mode === 'file' || playback.mode === 'direct') && !assigned.chairmanVideoPlaybackEnded) {
      throw new AppError(400, 'Watch the full video to continue');
    }
    const student = await prisma.student.update({
      where: { id: assigned.id },
      data: { chairmanVideoViewed: true },
      include: { specialization: true, group: true },
    });
    res.json({ user: publicStudent(student), onboarding: await onboardingState(student) });
  } catch (err) {
    next(err);
  }
});

// --- admin student management ---
studentsRouter.get('/', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20)));
    const sortBy = STUDENT_SORT.includes(req.query.sortBy as (typeof STUDENT_SORT)[number])
      ? String(req.query.sortBy)
      : '';
    const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
    const where = studentListWhere(req);
    const [total, rows] = await Promise.all([
      prisma.student.count({ where }),
      prisma.student.findMany({
        where,
        include: { specialization: true, group: true },
        orderBy: studentListOrderBy(sortBy, sortDir),
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    res.json({
      total,
      page,
      pageSize,
      students: rows.map((s) => publicStudent(s)),
    });
  } catch (err) {
    next(err);
  }
});

studentsRouter.get('/ids', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const where = studentListWhere(req);
    const rows = await prisma.student.findMany({ where, select: { id: true } });
    res.json({ ids: rows.map((r) => r.id), total: rows.length });
  } catch (err) {
    next(err);
  }
});

studentsRouter.get('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const student = await prisma.student.findUnique({
      where: { id: req.params.id },
      include: {
        specialization: true,
        group: true,
        attendanceRecords: { include: { session: true } },
        attempts: { include: { quiz: true }, orderBy: { startedAt: 'desc' } },
      },
    });
    if (!student) throw new AppError(404, 'Student not found');
    res.json({ student: { ...publicStudent(student), attendanceRecords: student.attendanceRecords, attempts: student.attempts } });
  } catch (err) {
    next(err);
  }
});

const adminPatchSchema = z
  .object({
    isActive: z.boolean().optional(),
    groupId: z.string().uuid().nullable().optional(),
    password: z.string().min(8).optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
    email: z.string().email().optional(),
    phone: z.string().min(10).optional(),
    specializationId: z.string().uuid().nullable().optional(),
    chairmanVideoFilename: z.string().trim().min(1).nullable().optional(),
    chairmanVideoUrl: z.string().trim().min(1).max(2000).nullable().optional(),
    chairmanVideoViewed: z.boolean().optional(),
    medicalCondition: z.string().trim().max(2000).nullable().optional(),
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
      v.chairmanVideoFilename !== undefined ||
      v.chairmanVideoUrl !== undefined ||
      v.chairmanVideoViewed !== undefined ||
      v.medicalCondition !== undefined ||
      v.reResolveVideo === true,
    { message: 'No fields to update' },
  );

const bulkUpdateSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1).max(2000),
    groupId: z.string().uuid().nullable().optional(),
    specializationId: z.string().uuid().nullable().optional(),
    isActive: z.boolean().optional(),
    chairmanVideoFilename: z.string().trim().min(1).nullable().optional(),
    chairmanVideoUrl: z.string().trim().min(1).max(2000).nullable().optional(),
    chairmanVideoViewed: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.groupId !== undefined ||
      v.specializationId !== undefined ||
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
  chairmanVideoFilename?: string | null;
  chairmanVideoUrl?: string | null;
  chairmanVideoViewed?: boolean;
  chairmanVideoPlaybackEnded?: boolean;
  medicalCondition?: string | null;
  passwordHash?: string;
  sessionVersion?: { increment: number };
  groupId?: string | null;
  groupSelectionLocked?: boolean;
  groupSelectedAt?: Date | null;
};

async function buildAdminStudentPatch(
  student: { id: string; firstName: string | null; lastName: string | null; fullName: string | null },
  body: z.infer<typeof adminPatchSchema>,
): Promise<AdminStudentPatch> {
  const data: AdminStudentPatch = {};
  if (body.isActive !== undefined) data.isActive = body.isActive;
  if (body.fullName !== undefined) {
    data.fullName = body.fullName;
    const composed =
      student.firstName && student.lastName ? `${student.firstName} ${student.lastName}`.trim() : student.fullName;
    if (body.fullName.trim() !== (composed ?? '').trim()) {
      data.firstName = null;
      data.lastName = null;
    }
  }
  if (body.email !== undefined) {
    const email = normalizeEmail(body.email);
    const clash = await prisma.student.findFirst({ where: { email, id: { not: student.id } } });
    if (clash) throw new AppError(409, 'An account with this email already exists', 'DUPLICATE_EMAIL');
    data.email = email;
  }
  if (body.phone !== undefined) {
    const phone = normalizePhone(body.phone);
    if (!isValidPhone(phone)) throw new AppError(400, 'Enter a valid 10-digit mobile number', 'INVALID_PHONE');
    const clash = await prisma.student.findFirst({ where: { phone, id: { not: student.id } } });
    if (clash) throw new AppError(409, 'An account with this phone number already exists', 'DUPLICATE_PHONE');
    data.phone = phone;
  }
  if (body.specializationId !== undefined) {
    if (body.specializationId) {
      const spec = await prisma.specialization.findFirst({
        where: { id: body.specializationId, active: true },
      });
      if (!spec) throw new AppError(400, 'Select a valid specialization');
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
  if (body.password) {
    data.passwordHash = await bcrypt.hash(body.password, 10);
    data.sessionVersion = { increment: 1 };
  }
  return data;
}

studentsRouter.post('/bulk-update', requireAuth, requireAdmin, validateBody(bulkUpdateSchema), async (req, res, next) => {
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
      const spec = await prisma.specialization.findFirst({
        where: { id: body.specializationId, active: true },
      });
      if (!spec) throw new AppError(400, 'Select a valid specialization');
    }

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
        const currentCount = await tx.student.count({ where: { groupId: body.groupId } });
        if (currentCount + incoming > group.capacity) {
          throw new AppError(409, 'Target group is at capacity', 'GROUP_FULL');
        }
      }

      const data: AdminStudentPatch = {};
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

    res.json({ updated });
  } catch (err) {
    next(err);
  }
});

studentsRouter.patch('/:id', requireAuth, requireAdmin, validateBody(adminPatchSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof adminPatchSchema>;
    const student = await prisma.student.findUnique({ where: { id: req.params.id } });
    if (!student) throw new AppError(404, 'Student not found');

    const data = await buildAdminStudentPatch(student, body);
    const { groupId } = body;

    if (groupId) {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM groups WHERE id = ${groupId} FOR UPDATE`;
        const group = await tx.group.findFirst({ where: { id: groupId, active: true } });
        if (!group) throw new AppError(404, 'Group not found');
        const count = await tx.student.count({
          where: { groupId, id: { not: student.id } },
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
          ...(groupId === null ? { groupId: null, groupSelectionLocked: false, groupSelectedAt: null } : {}),
        },
      });
    }

    const updated = await prisma.student.findUnique({
      where: { id: student.id },
      include: { specialization: true, group: true },
    });
    res.json({ student: publicStudent(updated!) });
  } catch (err) {
    next(err);
  }
});
