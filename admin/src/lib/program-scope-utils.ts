import {
  PROGRAM_SCOPE_STORAGE_KEY,
  type CollegeOption,
  type ProgramScope,
} from './program-scope-types';

let scopeSnapshot: ProgramScope | null = null;

export function getProgramScopeSnapshot(): ProgramScope | null {
  return scopeSnapshot;
}

export function setScopeSnapshot(scope: ProgramScope | null) {
  scopeSnapshot = scope;
}

export function readStoredScope(): ProgramScope | null {
  try {
    const raw = localStorage.getItem(PROGRAM_SCOPE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProgramScope;
    if (!parsed?.collegeId || !parsed?.courseId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeStoredScope(scope: ProgramScope | null) {
  if (!scope) {
    localStorage.removeItem(PROGRAM_SCOPE_STORAGE_KEY);
    return;
  }
  localStorage.setItem(PROGRAM_SCOPE_STORAGE_KEY, JSON.stringify(scope));
}

export function findValidScope(
  colleges: CollegeOption[],
  candidate: ProgramScope | null,
): ProgramScope | null {
  if (!candidate) return null;
  const college = colleges.find((c) => c.id === candidate.collegeId && c.active);
  if (!college) return null;
  const course = college.courses.find((c) => c.id === candidate.courseId && c.active);
  if (!course) return null;
  return { collegeId: college.id, courseId: course.id };
}
