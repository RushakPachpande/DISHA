import { prisma } from './prisma.js';
import { AppError } from './errors.js';

export type StudentProgramAssignmentPatch = {
  collegeId?: string | null;
  courseId?: string | null;
  specializationId?: string | null;
  groupId?: string | null;
  groupSelectionLocked?: boolean;
  groupSelectedAt?: Date | null;
};

type StudentProgramState = {
  collegeId: string | null;
  courseId: string | null;
  specializationId: string | null;
  groupId: string | null;
};

type ProgramAssignmentInput = {
  collegeId?: string | null;
  courseId?: string | null;
  specializationId?: string | null;
  groupId?: string | null;
};

/** Resolve college/course changes for a student; clears group/spec when program scope changes. */
export async function resolveStudentProgramAssignment(
  student: StudentProgramState,
  body: ProgramAssignmentInput,
): Promise<StudentProgramAssignmentPatch> {
  const patch: StudentProgramAssignmentPatch = {};

  let nextCollegeId = body.collegeId !== undefined ? body.collegeId : student.collegeId;
  let nextCourseId = body.courseId !== undefined ? body.courseId : student.courseId;

  if (body.courseId !== undefined) {
    if (body.courseId) {
      const course = await prisma.course.findFirst({
        where: { id: body.courseId, active: true },
      });
      if (!course) throw new AppError(400, 'Select a valid course');
      if (nextCollegeId && course.collegeId !== nextCollegeId) {
        throw new AppError(400, 'Course does not belong to the selected college');
      }
      patch.courseId = course.id;
      patch.collegeId = course.collegeId;
      nextCollegeId = course.collegeId;
      nextCourseId = course.id;
    } else {
      patch.courseId = null;
      nextCourseId = null;
    }
  }

  if (body.collegeId !== undefined) {
    if (body.collegeId) {
      const college = await prisma.college.findFirst({
        where: { id: body.collegeId, active: true },
      });
      if (!college) throw new AppError(400, 'Select a valid college');
      patch.collegeId = body.collegeId;
      nextCollegeId = body.collegeId;
      if (nextCourseId) {
        const course = await prisma.course.findUnique({ where: { id: nextCourseId } });
        if (!course || course.collegeId !== body.collegeId) {
          patch.courseId = null;
          nextCourseId = null;
        }
      }
    } else {
      patch.collegeId = null;
      patch.courseId = null;
      nextCollegeId = null;
      nextCourseId = null;
    }
  }

  const programChanged =
    (patch.collegeId !== undefined && patch.collegeId !== student.collegeId) ||
    (patch.courseId !== undefined && patch.courseId !== student.courseId);

  if (programChanged) {
    if (body.specializationId === undefined && student.specializationId) {
      const spec = await prisma.specialization.findUnique({ where: { id: student.specializationId } });
      if (!spec || spec.courseId !== nextCourseId) patch.specializationId = null;
    }
    if (body.groupId === undefined && student.groupId) {
      const group = await prisma.group.findUnique({ where: { id: student.groupId } });
      if (!group || group.courseId !== nextCourseId) {
        patch.groupId = null;
        patch.groupSelectionLocked = false;
        patch.groupSelectedAt = null;
      }
    }
  }

  return patch;
}

export async function resolveBulkProgramAssignment(body: {
  collegeId?: string | null;
  courseId?: string | null;
}): Promise<StudentProgramAssignmentPatch> {
  const patch: StudentProgramAssignmentPatch = {};

  if (body.courseId !== undefined) {
    if (body.courseId) {
      const course = await prisma.course.findFirst({
        where: { id: body.courseId, active: true },
      });
      if (!course) throw new AppError(400, 'Select a valid course');
      if (body.collegeId && body.collegeId !== course.collegeId) {
        throw new AppError(400, 'Course does not belong to the selected college');
      }
      patch.courseId = course.id;
      patch.collegeId = course.collegeId;
    } else {
      patch.courseId = null;
    }
    patch.specializationId = null;
    patch.groupId = null;
    patch.groupSelectionLocked = false;
    patch.groupSelectedAt = null;
    return patch;
  }

  if (body.collegeId !== undefined) {
    if (body.collegeId) {
      const college = await prisma.college.findFirst({
        where: { id: body.collegeId, active: true },
      });
      if (!college) throw new AppError(400, 'Select a valid college');
      patch.collegeId = body.collegeId;
      if (body.courseId === undefined) patch.courseId = null;
    } else {
      patch.collegeId = null;
      patch.courseId = null;
    }
    patch.specializationId = null;
    patch.groupId = null;
    patch.groupSelectionLocked = false;
    patch.groupSelectedAt = null;
  }

  return patch;
}

export async function assertSpecializationForCourse(
  specializationId: string,
  courseId: string | null | undefined,
) {
  const spec = await prisma.specialization.findFirst({
    where: { id: specializationId, active: true },
  });
  if (!spec) throw new AppError(400, 'Select a valid specialization');
  if (courseId && spec.courseId !== courseId) {
    throw new AppError(400, 'Specialization does not belong to the selected course');
  }
  return spec;
}
