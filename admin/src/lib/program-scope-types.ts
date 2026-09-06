export const PROGRAM_SCOPE_STORAGE_KEY = 'disha.admin.programScope';

export type ProgramScope = {
  collegeId: string;
  courseId: string;
};

export type CourseOption = {
  id: string;
  name: string;
  code: string;
  active: boolean;
};

export type CollegeOption = {
  id: string;
  name: string;
  active: boolean;
  courses: CourseOption[];
};

export type ProgramWindow = { start: string | null; end: string | null };
