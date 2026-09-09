import type { Request } from 'express';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import type { AuthedRequest } from '../middleware/auth.js';
import { isCourseScopedAdmin, isSuperAdmin, isChairman } from './portal-actor.js';

export type ProgramScope = {
  collegeId: string;
  courseId: string;
};

export type ProgramFilter = {
  collegeIds: string[];
  courseIds: string[];
};

export type ScopedRequest = AuthedRequest & {
  programScope?: ProgramScope;
  programFilter?: ProgramFilter;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readQueryParam(req: Request, key: string): string | undefined {
  const raw = req.query[key];
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed || undefined;
  }
  if (Array.isArray(raw) && typeof raw[0] === 'string') {
    const trimmed = raw[0].trim();
    return trimmed || undefined;
  }
  return undefined;
}

function readQueryParamList(req: Request, key: string): string[] {
  const raw = req.query[key];
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (Array.isArray(raw)) {
    return raw
      .flatMap((item) => (typeof item === 'string' ? item.split(',') : []))
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return [];
}

function assertUuid(value: string, label: string) {
  if (!UUID_RE.test(value)) {
    throw new AppError(
      400,
      `Invalid ${label}. Select a valid college and course from the program filter.`,
    );
  }
}

export async function resolveProgramScopePair(
  collegeId: string,
  courseId: string,
): Promise<ProgramScope> {
  assertUuid(collegeId, 'college');
  assertUuid(courseId, 'course');
  const course = await prisma.course.findFirst({
    where: { id: courseId, collegeId, active: true },
    select: { id: true, collegeId: true },
  });
  if (!course) {
    throw new AppError(
      400,
      'The selected college and course combination is invalid or inactive. Choose an active program from the filter.',
    );
  }
  return { collegeId: course.collegeId, courseId: course.id };
}

async function loadActorCourseScope(adminUserId: string): Promise<ProgramScope | null> {
  const admin = await prisma.adminUser.findUnique({
    where: { id: adminUserId },
    select: {
      role: true,
      courseId: true,
      course: { select: { id: true, collegeId: true, active: true } },
    },
  });
  if (admin) {
    if (isCourseScopedAdmin({ role: admin.role, courseId: admin.courseId })) {
      if (!admin.course?.active) {
        throw new AppError(
          403,
          'Your assigned course is inactive. Contact a super admin to update your assignment.',
        );
      }
      return { collegeId: admin.course.collegeId, courseId: admin.course.id };
    }
    return null;
  }

  const hod = await prisma.hodUser.findUnique({
    where: { id: adminUserId },
    select: {
      courseId: true,
      course: { select: { id: true, collegeId: true, active: true } },
    },
  });
  if (hod) {
    if (!hod.courseId || !hod.course) {
      return null;
    }
    if (!hod.course.active) {
      throw new AppError(
        403,
        'Your assigned course is inactive. Contact a super admin to update your assignment.',
      );
    }
    return { collegeId: hod.course.collegeId, courseId: hod.course.id };
  }

  // Chairman / mentor / missing: no locked course scope
  const chairman = await prisma.chairmanUser.findUnique({
    where: { id: adminUserId },
    select: { id: true },
  });
  if (chairman) return null;

  const mentor = await prisma.mentorUser.findUnique({
    where: { id: adminUserId },
    select: { id: true },
  });
  if (mentor) return null;

  throw new AppError(401, 'Admin account not found. Sign in again.');
}

export async function resolveAdminProgramScope(req: AuthedRequest): Promise<ProgramScope> {
  const locked = req.auth?.sub ? await loadActorCourseScope(req.auth.sub) : null;
  if (locked) {
    const collegeId = readQueryParam(req, 'collegeId');
    const courseId = readQueryParam(req, 'courseId');
    if (collegeId && collegeId !== locked.collegeId) {
      throw new AppError(
        403,
        'You can only access your assigned college. Clear any other college selection and try again.',
      );
    }
    if (courseId && courseId !== locked.courseId) {
      throw new AppError(
        403,
        'You can only access your assigned course. Clear any other course selection and try again.',
      );
    }
    return locked;
  }

  const collegeId = readQueryParam(req, 'collegeId');
  const courseId = readQueryParam(req, 'courseId');
  if (!collegeId || !courseId) {
    throw new AppError(
      400,
      'Select a college and course in the program filter before continuing.',
      'PROGRAM_SCOPE_REQUIRED',
    );
  }
  return resolveProgramScopePair(collegeId, courseId);
}

export async function resolveAdminProgramFilter(req: AuthedRequest): Promise<ProgramFilter> {
  const locked = req.auth?.sub ? await loadActorCourseScope(req.auth.sub) : null;
  if (locked) {
    return { collegeIds: [locked.collegeId], courseIds: [locked.courseId] };
  }

  const role = req.auth?.role;
  const multiAllowed = role === 'super_admin' || role === 'chairman';
  if (!multiAllowed) {
    const scope = await resolveAdminProgramScope(req);
    return { collegeIds: [scope.collegeId], courseIds: [scope.courseId] };
  }

  let collegeIds = readQueryParamList(req, 'collegeIds');
  if (collegeIds.length === 0) {
    const single = readQueryParam(req, 'collegeId');
    if (single) collegeIds = [single];
  }
  let courseIds = readQueryParamList(req, 'courseIds');
  if (courseIds.length === 0) {
    const single = readQueryParam(req, 'courseId');
    if (single) courseIds = [single];
  }

  if (collegeIds.length === 0 || courseIds.length === 0) {
    throw new AppError(
      400,
      'Select at least one college and course in the program filter before continuing.',
      'PROGRAM_FILTER_REQUIRED',
    );
  }

  for (const id of collegeIds) assertUuid(id, 'collegeId');
  for (const id of courseIds) assertUuid(id, 'courseId');

  const courses = await prisma.course.findMany({
    where: {
      id: { in: courseIds },
      collegeId: { in: collegeIds },
      active: true,
    },
    select: { id: true, collegeId: true },
  });
  if (courses.length === 0) {
    throw new AppError(
      400,
      'The selected college and course filter is invalid. Choose active programs from the filter and try again.',
    );
  }

  const resolvedCourseIds = [...new Set(courses.map((c) => c.id))];
  const resolvedCollegeIds = [...new Set(courses.map((c) => c.collegeId))];
  return { collegeIds: resolvedCollegeIds, courseIds: resolvedCourseIds };
}

export async function resolveStudentProgramScope(studentId: string): Promise<ProgramScope> {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: {
      collegeId: true,
      courseId: true,
      course: { select: { id: true, collegeId: true } },
    },
  });
  if (!student?.collegeId || !student.courseId || !student.course) {
    throw new AppError(
      400,
      'Your student profile is missing a college or course. Complete profile setup or contact an administrator.',
    );
  }
  // Prefer the course's college binding so a mismatched Student.collegeId cannot widen access.
  if (student.course.collegeId !== student.collegeId) {
    throw new AppError(
      400,
      'Your student profile is missing a college or course. Complete profile setup or contact an administrator.',
    );
  }
  return { collegeId: student.course.collegeId, courseId: student.course.id };
}

/** Assert a course-bound resource belongs to the authenticated student's program. */
export async function assertStudentOwnsCourseResource<T extends { courseId: string | null }>(
  studentId: string,
  resource: T | null,
): Promise<T> {
  const scope = await resolveStudentProgramScope(studentId);
  return assertCourseResource(scope, resource);
}

export async function resolveMentorProgramScope(groupId: string): Promise<ProgramScope> {
  const group = await prisma.group.findUnique({
    where: { id: groupId },
    select: { courseId: true, course: { select: { collegeId: true } } },
  });
  if (!group?.courseId || !group.course?.collegeId) {
    throw new AppError(400, 'Mentor group program is not configured');
  }
  return { collegeId: group.course.collegeId, courseId: group.courseId };
}

export function studentWhere(scope: ProgramScope) {
  return {
    collegeId: scope.collegeId,
    courseId: scope.courseId,
  };
}

export function studentWhereFilter(filter: ProgramFilter) {
  return {
    collegeId: { in: filter.collegeIds },
    courseId: { in: filter.courseIds },
  };
}

export function groupWhere(scope: ProgramScope) {
  return { courseId: scope.courseId };
}

export function groupWhereFilter(filter: ProgramFilter) {
  return { courseId: { in: filter.courseIds } };
}

export function contentWhere(scope: ProgramScope) {
  return { courseId: scope.courseId };
}

export function contentWhereFilter(filter: ProgramFilter) {
  return { courseId: { in: filter.courseIds } };
}

export async function assertResourceInScope(
  scope: ProgramScope,
  resource: { collegeId?: string | null; courseId?: string | null } | null,
) {
  if (!resource) {
    throw new AppError(
      404,
      'This item was not found in the selected program. Confirm the program filter and try again.',
    );
  }
  if (resource.courseId && resource.courseId !== scope.courseId) {
    throw new AppError(
      404,
      'This item was not found in the selected program. Confirm the program filter and try again.',
    );
  }
  if (resource.collegeId && resource.collegeId !== scope.collegeId) {
    throw new AppError(
      404,
      'This item was not found in the selected program. Confirm the program filter and try again.',
    );
  }
}

export async function assertCourseResource<T extends { courseId: string | null }>(
  scope: ProgramScope,
  resource: T | null,
): Promise<T> {
  if (!resource || resource.courseId !== scope.courseId) {
    throw new AppError(
      404,
      'This item was not found in the selected program. Confirm the program filter and try again.',
    );
  }
  return resource;
}

export async function assertStudentInScope(scope: ProgramScope, studentId: string) {
  const student = await prisma.student.findFirst({
    where: { id: studentId, ...studentWhere(scope) },
    select: { id: true },
  });
  if (!student) {
    throw new AppError(
      404,
      'Student not found in the selected program. Confirm the student belongs to this college and course.',
    );
  }
}

export async function assertGroupInScope(scope: ProgramScope, groupId: string) {
  const group = await prisma.group.findFirst({
    where: { id: groupId, ...groupWhere(scope) },
    select: { id: true },
  });
  if (!group) {
    throw new AppError(
      404,
      'Group not found in the selected program. Confirm the group belongs to this college and course.',
    );
  }
}

export function requireProgramScope() {
  return async (req: ScopedRequest, _res: unknown, next: (err?: unknown) => void) => {
    try {
      req.programScope = await resolveAdminProgramScope(req);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireProgramFilter() {
  return async (req: ScopedRequest, _res: unknown, next: (err?: unknown) => void) => {
    try {
      req.programFilter = await resolveAdminProgramFilter(req);
      if (req.programFilter.courseIds.length === 1 && req.programFilter.collegeIds.length === 1) {
        req.programScope = {
          collegeId: req.programFilter.collegeIds[0]!,
          courseId: req.programFilter.courseIds[0]!,
        };
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function scopeQuery(req: ScopedRequest): ProgramScope {
  if (!req.programScope) {
    throw new AppError(500, 'Program scope missing on request');
  }
  return req.programScope;
}

export function filterQuery(req: ScopedRequest): ProgramFilter {
  if (!req.programFilter) {
    throw new AppError(500, 'Program filter missing on request');
  }
  return req.programFilter;
}

export function canUseMultiProgramFilter(role: string | undefined) {
  return isSuperAdmin({ role: role ?? '' }) || isChairman({ role: role ?? '' });
}
