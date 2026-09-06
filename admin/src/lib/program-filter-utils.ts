import { bindProgramFilter } from './api';
import type { CollegeOption } from './program-scope-types';
import {
  PROGRAM_FILTER_STORAGE_KEY,
  type CourseGroup,
  type CourseOffering,
  type ProgramFilter,
} from './program-filter-types';

let filterSnapshot: ProgramFilter | null = null;

export function getProgramFilterSnapshot(): ProgramFilter | null {
  return filterSnapshot;
}

export function setFilterSnapshot(filter: ProgramFilter | null) {
  filterSnapshot = filter;
}

function normalizeCourseName(name: string) {
  return name.trim().toLowerCase();
}

function activeColleges(colleges: CollegeOption[]) {
  return colleges.filter((c) => c.active);
}

function activeCoursesForCollege(college: CollegeOption) {
  return college.courses.filter((c) => c.active);
}

export function buildCourseGroups(colleges: CollegeOption[]): CourseGroup[] {
  const byKey = new Map<string, CourseGroup>();
  for (const college of activeColleges(colleges)) {
    for (const course of activeCoursesForCollege(college)) {
      const key = normalizeCourseName(course.name);
      if (!key) continue;
      const existing = byKey.get(key);
      const offering: CourseOffering = {
        collegeId: college.id,
        collegeName: college.name,
        courseId: course.id,
        courseName: course.name.trim(),
      };
      if (existing) {
        existing.offerings.push(offering);
      } else {
        byKey.set(key, { name: course.name.trim(), key, offerings: [offering] });
      }
    }
  }
  const groups = [...byKey.values()];
  for (const group of groups) {
    group.offerings.sort((a, b) => a.collegeName.localeCompare(b.collegeName));
  }
  groups.sort((a, b) => a.name.localeCompare(b.name));
  return groups;
}

export function filterFromOfferings(offerings: CourseOffering[]): ProgramFilter | null {
  if (offerings.length === 0) return null;
  const sorted = [...offerings].sort((a, b) => a.collegeName.localeCompare(b.collegeName));
  return {
    collegeIds: sorted.map((o) => o.collegeId),
    courseIds: sorted.map((o) => o.courseId),
  };
}

/** Offerings included in the committed multi-program filter, sorted by college name. */
export function selectedOfferings(
  filter: ProgramFilter | null,
  colleges: CollegeOption[],
): CourseOffering[] {
  if (!filter?.collegeIds.length || !filter.courseIds.length) return [];
  const offerings = buildCourseGroups(colleges).flatMap((g) => g.offerings);
  const selected = offerings.filter(
    (o) => filter.collegeIds.includes(o.collegeId) && filter.courseIds.includes(o.courseId),
  );
  selected.sort((a, b) => a.collegeName.localeCompare(b.collegeName));
  return selected;
}

export function primaryOffering(
  filter: ProgramFilter,
  colleges: CollegeOption[],
): CourseOffering | null {
  return selectedOfferings(filter, colleges)[0] ?? null;
}

/** Prefer current scope when it is still in the filter; otherwise the primary offering. */
export function resolveEditOffering(
  filter: ProgramFilter | null,
  colleges: CollegeOption[],
  scope: { collegeId: string; courseId: string } | null | undefined,
): CourseOffering | null {
  const offerings = selectedOfferings(filter, colleges);
  if (offerings.length === 0) return null;
  if (scope) {
    const match = offerings.find(
      (o) => o.collegeId === scope.collegeId && o.courseId === scope.courseId,
    );
    if (match) return match;
  }
  return offerings[0] ?? null;
}

export function courseNameForFilter(
  colleges: CollegeOption[],
  filter: ProgramFilter | null,
): string | null {
  if (!filter?.courseIds.length) return null;
  const groups = buildCourseGroups(colleges);
  const names = new Set<string>();
  for (const group of groups) {
    for (const offering of group.offerings) {
      if (filter.courseIds.includes(offering.courseId)) names.add(group.name);
    }
  }
  if (names.size === 0) return null;
  // Prefer first group order if multiple names leaked in (migrate to one).
  for (const group of groups) {
    if (names.has(group.name)) return group.name;
  }
  return [...names][0] ?? null;
}

export function findValidFilter(
  colleges: CollegeOption[],
  candidate: ProgramFilter | null,
): ProgramFilter | null {
  if (!candidate?.collegeIds.length || !candidate.courseIds.length) return null;
  const groups = buildCourseGroups(colleges);
  const courseName = courseNameForFilter(colleges, candidate);
  if (!courseName) return null;
  const group = groups.find((g) => g.name === courseName);
  if (!group) return null;
  const collegeSet = new Set(candidate.collegeIds);
  const selected = group.offerings.filter((o) => collegeSet.has(o.collegeId));
  return filterFromOfferings(selected);
}

export function defaultFilter(colleges: CollegeOption[]): ProgramFilter | null {
  const groups = buildCourseGroups(colleges);
  const first = groups[0];
  if (!first) return null;
  return filterFromOfferings(first.offerings);
}

export function readStoredFilter(): ProgramFilter | null {
  try {
    const raw = localStorage.getItem(PROGRAM_FILTER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProgramFilter;
    if (!Array.isArray(parsed?.collegeIds) || !Array.isArray(parsed?.courseIds)) return null;
    if (parsed.collegeIds.length === 0 || parsed.courseIds.length === 0) return null;
    return {
      collegeIds: [...new Set(parsed.collegeIds)],
      courseIds: [...new Set(parsed.courseIds)],
    };
  } catch {
    return null;
  }
}

export function writeStoredFilter(filter: ProgramFilter | null) {
  if (!filter?.collegeIds.length || !filter.courseIds.length) {
    localStorage.removeItem(PROGRAM_FILTER_STORAGE_KEY);
    return;
  }
  localStorage.setItem(
    PROGRAM_FILTER_STORAGE_KEY,
    JSON.stringify({
      collegeIds: [...filter.collegeIds],
      courseIds: [...filter.courseIds],
    }),
  );
}

const bootFilter = readStoredFilter();
setFilterSnapshot(bootFilter);
bindProgramFilter(getProgramFilterSnapshot);

export function filterLabelFrom(colleges: CollegeOption[], filter: ProgramFilter | null) {
  if (!filter?.courseIds.length) return '';
  const courseName = courseNameForFilter(colleges, filter);
  if (!courseName) return '';
  const group = buildCourseGroups(colleges).find((g) => g.name === courseName);
  const collegeNames = (group?.offerings ?? [])
    .filter((o) => filter.collegeIds.includes(o.collegeId))
    .map((o) => o.collegeName);
  if (collegeNames.length === 0) return courseName;
  if (collegeNames.length <= 2) return `${courseName} · ${collegeNames.join(', ')}`;
  return `${courseName} · ${collegeNames.length} colleges`;
}

export function primaryLabelFrom(colleges: CollegeOption[], filter: ProgramFilter | null) {
  if (!filter || filter.collegeIds.length <= 1) return '';
  const primary = primaryOffering(filter, colleges);
  if (!primary) return '';
  // Fallback label when scope is not yet available; ProgramFilterBar prefers live scopeLabel.
  return `Editing: ${primary.collegeName}`;
}

export function sameFilter(a: ProgramFilter | null, b: ProgramFilter | null) {
  if (!a || !b) return a === b;
  const ac = [...a.collegeIds].sort().join();
  const bc = [...b.collegeIds].sort().join();
  const aq = [...a.courseIds].sort().join();
  const bq = [...b.courseIds].sort().join();
  return ac === bc && aq === bq;
}

/** Stable key for React Query when program selection changes. */
export function programFilterQueryKey(filter: ProgramFilter | null | undefined): string {
  if (!filter?.collegeIds.length || !filter.courseIds.length) return 'none';
  return `${[...filter.collegeIds].sort().join(',')}|${[...filter.courseIds].sort().join(',')}`;
}
