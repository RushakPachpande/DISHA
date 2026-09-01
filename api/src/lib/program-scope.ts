import type { Request } from 'express';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import type { AuthedRequest } from '../middleware/auth.js';

export type ProgramScope = {
  collegeId: string;
  courseId: string;
};

export type ScopedRequest = AuthedRequest & {
  programScope?: ProgramScope;
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readQueryParam(req: Request, key: string): string | undefined {
  const raw = req.query[key];
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed || undefined;
}

function assertUuid(value: string, label: string) {
  if (!UUID_RE.test(value)) {
    throw new AppError(400, `Invalid ${label}`);
  }
}

export async function resolveProgramScopePair(
  collegeId: string,
  courseId: string,
): Promise<ProgramScope> {
  assertUuid(collegeId, 'collegeId');
  assertUuid(courseId, 'courseId');
  const course = await prisma.course.findFirst({
    where: { id: courseId, collegeId, active: true },
    select: { id: true, collegeId: true },
  });
  if (!course) {
    throw new AppError(400, 'Invalid college and course selection');
  }
  return { collegeId: course.collegeId, courseId: course.id };
}

export async function resolveAdminProgramScope(req: Request): Promise<ProgramScope> {
  const collegeId = readQueryParam(req, 'collegeId');
  const courseId = readQueryParam(req, 'courseId');
  if (!collegeId || !courseId) {
    throw new AppError(400, 'collegeId and courseId are required', 'PROGRAM_SCOPE_REQUIRED');
  }
  return resolveProgramScopePair(collegeId, courseId);
}

export async function resolveStudentProgramScope(studentId: string): Promise<ProgramScope> {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: { collegeId: true, courseId: true },
  });
  if (!student?.collegeId || !student.courseId) {
    throw new AppError(400, 'Student program is not configured');
  }
  return { collegeId: student.collegeId, courseId: student.courseId };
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

export function groupWhere(scope: ProgramScope) {
  return { courseId: scope.courseId };
}

export function contentWhere(scope: ProgramScope) {
  return { courseId: scope.courseId };
}

export async function assertResourceInScope(
  scope: ProgramScope,
  resource: { collegeId?: string | null; courseId?: string | null } | null,
) {
  if (!resource) {
    throw new AppError(404, 'Not found');
  }
  if (resource.courseId && resource.courseId !== scope.courseId) {
    throw new AppError(404, 'Not found');
  }
  if (resource.collegeId && resource.collegeId !== scope.collegeId) {
    throw new AppError(404, 'Not found');
  }
}

export async function assertCourseResource<T extends { courseId: string | null }>(
  scope: ProgramScope,
  resource: T | null,
): Promise<T> {
  if (!resource || resource.courseId !== scope.courseId) {
    throw new AppError(404, 'Not found');
  }
  return resource;
}

export async function assertStudentInScope(scope: ProgramScope, studentId: string) {
  const student = await prisma.student.findFirst({
    where: { id: studentId, ...studentWhere(scope) },
    select: { id: true },
  });
  if (!student) throw new AppError(404, 'Not found');
}

export async function assertGroupInScope(scope: ProgramScope, groupId: string) {
  const group = await prisma.group.findFirst({
    where: { id: groupId, ...groupWhere(scope) },
    select: { id: true },
  });
  if (!group) throw new AppError(404, 'Not found');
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

export function scopeQuery(req: ScopedRequest): ProgramScope {
  if (!req.programScope) {
    throw new AppError(500, 'Program scope missing on request');
  }
  return req.programScope;
}
