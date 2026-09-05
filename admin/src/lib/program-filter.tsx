import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Filter } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { bindProgramFilter } from '@/lib/api';
import { isCourseScopedAdmin, useAuth } from '@/lib/auth';
import { type CollegeOption, useProgramScope } from '@/lib/program-scope';
import { cn } from '@/lib/utils';

export const PROGRAM_FILTER_STORAGE_KEY = 'disha.admin.programFilter';

export type ProgramFilter = {
  collegeIds: string[];
  courseIds: string[];
};

type ProgramFilterState = {
  filter: ProgramFilter | null;
  filterReady: boolean;
  canUseFilter: boolean;
  setCollegeIds: (collegeIds: string[]) => void;
  toggleCollege: (collegeId: string) => void;
  toggleCourse: (courseId: string, collegeId: string) => void;
  applyFilter: () => Promise<void>;
  clearFilter: () => Promise<void>;
  draftCollegeIds: string[];
  draftCourseIds: string[];
  pending: boolean;
  filterTransitioning: boolean;
  filterLabel: string;
};

const ProgramFilterContext = createContext<ProgramFilterState | null>(null);

let filterSnapshot: ProgramFilter | null = null;

export function getProgramFilterSnapshot(): ProgramFilter | null {
  return filterSnapshot;
}

function setFilterSnapshot(filter: ProgramFilter | null) {
  filterSnapshot = filter;
}

function readStoredFilter(): ProgramFilter | null {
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

function writeStoredFilter(filter: ProgramFilter | null) {
  if (!filter || filter.collegeIds.length === 0 || filter.courseIds.length === 0) {
    localStorage.removeItem(PROGRAM_FILTER_STORAGE_KEY);
    return;
  }
  localStorage.setItem(PROGRAM_FILTER_STORAGE_KEY, JSON.stringify(filter));
}

const bootFilter = readStoredFilter();
setFilterSnapshot(bootFilter);
bindProgramFilter(getProgramFilterSnapshot);

function activeColleges(colleges: CollegeOption[]) {
  return colleges.filter((c) => c.active);
}

function activeCoursesForCollege(college: CollegeOption) {
  return college.courses.filter((c) => c.active);
}

function allActiveCourseEntries(colleges: CollegeOption[]) {
  return activeColleges(colleges).flatMap((college) =>
    activeCoursesForCollege(college).map((course) => ({
      collegeId: college.id,
      courseId: course.id,
      name: course.name,
    })),
  );
}

function findValidFilter(colleges: CollegeOption[], candidate: ProgramFilter | null): ProgramFilter | null {
  if (!candidate) return null;
  const entries = allActiveCourseEntries(colleges);
  const validCourseIds = new Set(entries.map((e) => e.courseId));
  const validCollegeIds = new Set(entries.map((e) => e.collegeId));
  const courseIds = candidate.courseIds.filter((id) => validCourseIds.has(id));
  if (courseIds.length === 0) return null;
  const collegeIdsFromCourses = [
    ...new Set(entries.filter((e) => courseIds.includes(e.courseId)).map((e) => e.collegeId)),
  ];
  const collegeIds = candidate.collegeIds.filter((id) => validCollegeIds.has(id));
  const mergedCollegeIds = [...new Set([...collegeIds, ...collegeIdsFromCourses])];
  if (mergedCollegeIds.length === 0) return null;
  return { collegeIds: mergedCollegeIds, courseIds };
}

function defaultFilter(colleges: CollegeOption[]): ProgramFilter | null {
  const entries = allActiveCourseEntries(colleges);
  if (entries.length === 0) return null;
  return {
    collegeIds: [...new Set(entries.map((e) => e.collegeId))],
    courseIds: entries.map((e) => e.courseId),
  };
}

function filterLabelFrom(colleges: CollegeOption[], filter: ProgramFilter | null) {
  if (!filter) return '';
  const collegeNames = activeColleges(colleges)
    .filter((c) => filter.collegeIds.includes(c.id))
    .map((c) => c.name);
  const names = [
    ...new Set(
      allActiveCourseEntries(colleges)
        .filter((e) => filter.courseIds.includes(e.courseId))
        .map((e) => e.name),
    ),
  ];
  const collegePart =
    collegeNames.length === 0
      ? 'No colleges'
      : collegeNames.length <= 2
        ? collegeNames.join(', ')
        : `${collegeNames.length} colleges`;
  const coursePart =
    names.length === 0 ? 'No courses' : names.length <= 2 ? names.join(', ') : `${names.length} courses`;
  return `${collegePart} · ${coursePart}`;
}

function collegeCourseSelection(
  college: CollegeOption,
  draftCourseIds: string[],
): { selectedCount: number; total: number; checked: boolean | 'indeterminate' } {
  const courses = activeCoursesForCollege(college);
  const total = courses.length;
  const selectedCount = courses.filter((c) => draftCourseIds.includes(c.id)).length;
  if (total === 0 || selectedCount === 0) return { selectedCount, total, checked: false };
  if (selectedCount === total) return { selectedCount, total, checked: true };
  return { selectedCount, total, checked: 'indeterminate' };
}

export function ProgramFilterProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { colleges, collegesLoading } = useProgramScope();
  const initialized = useRef(false);
  const canUseFilter = user?.role === 'super_admin' || user?.role === 'chairman';
  const locked = isCourseScopedAdmin(user);

  const [draftCollegeIds, setDraftCollegeIds] = useState<string[]>([]);
  const [draftCourseIds, setDraftCourseIds] = useState<string[]>([]);
  const [filter, setFilter] = useState<ProgramFilter | null>(() => {
    const stored = readStoredFilter();
    setFilterSnapshot(canUseFilter ? stored : null);
    return canUseFilter ? stored : null;
  });
  const [filterTransitioning, setFilterTransitioning] = useState(false);

  useEffect(() => {
    bindProgramFilter(getProgramFilterSnapshot);
  }, []);

  useEffect(() => {
    if (locked || !canUseFilter) {
      setFilter(null);
      setFilterSnapshot(null);
      return;
    }
    if (collegesLoading) return;
    const valid = findValidFilter(colleges, filter) ?? defaultFilter(colleges);
    if (
      valid?.collegeIds.join() !== filter?.collegeIds.join() ||
      valid?.courseIds.join() !== filter?.courseIds.join()
    ) {
      setFilter(valid);
      setFilterSnapshot(valid);
      writeStoredFilter(valid);
    }
  }, [canUseFilter, colleges, collegesLoading, filter, locked]);

  useEffect(() => {
    if (!canUseFilter || locked || initialized.current || collegesLoading) return;
    initialized.current = true;
    const stored = findValidFilter(colleges, readStoredFilter()) ?? defaultFilter(colleges);
    if (stored) {
      setFilter(stored);
      setFilterSnapshot(stored);
      writeStoredFilter(stored);
      setDraftCollegeIds(stored.collegeIds);
      setDraftCourseIds(stored.courseIds);
    }
  }, [canUseFilter, colleges, collegesLoading, locked]);

  useEffect(() => {
    if (filter) {
      setDraftCollegeIds(filter.collegeIds);
      setDraftCourseIds(filter.courseIds);
    }
  }, [filter]);

  const applyFilter = useCallback(async () => {
    if (!canUseFilter || locked) return;
    const next = findValidFilter(colleges, { collegeIds: draftCollegeIds, courseIds: draftCourseIds });
    if (!next) return;
    setFilterTransitioning(true);
    try {
      setFilter(next);
      setFilterSnapshot(next);
      writeStoredFilter(next);
      await qc.invalidateQueries({ refetchType: 'active' });
    } finally {
      setFilterTransitioning(false);
    }
  }, [canUseFilter, colleges, draftCollegeIds, draftCourseIds, locked, qc]);

  const clearFilter = useCallback(async () => {
    if (!canUseFilter || locked) return;
    const next = defaultFilter(colleges);
    setFilterTransitioning(true);
    try {
      setFilter(next);
      setFilterSnapshot(next);
      writeStoredFilter(next);
      if (next) {
        setDraftCollegeIds(next.collegeIds);
        setDraftCourseIds(next.courseIds);
      }
      await qc.invalidateQueries({ refetchType: 'active' });
    } finally {
      setFilterTransitioning(false);
    }
  }, [canUseFilter, colleges, locked, qc]);

  const setCollegeIds = useCallback(
    (collegeIds: string[]) => {
      const unique = [...new Set(collegeIds)];
      setDraftCollegeIds(unique);
      const allowed = new Set(
        allActiveCourseEntries(colleges)
          .filter((e) => unique.includes(e.collegeId))
          .map((e) => e.courseId),
      );
      setDraftCourseIds((prev) => prev.filter((id) => allowed.has(id)));
    },
    [colleges],
  );

  const toggleCollege = useCallback(
    (collegeId: string) => {
      const college = colleges.find((c) => c.id === collegeId);
      if (!college) return;
      const courseIds = activeCoursesForCollege(college).map((c) => c.id);
      const selectedCount = courseIds.filter((id) => draftCourseIds.includes(id)).length;
      const fullySelected = courseIds.length > 0 && selectedCount === courseIds.length;

      if (fullySelected) {
        setDraftCollegeIds((prev) => prev.filter((id) => id !== collegeId));
        setDraftCourseIds((prev) => prev.filter((id) => !courseIds.includes(id)));
        return;
      }

      setDraftCollegeIds((prev) => (prev.includes(collegeId) ? prev : [...prev, collegeId]));
      setDraftCourseIds((prev) => [...new Set([...prev, ...courseIds])]);
    },
    [colleges, draftCourseIds],
  );

  const toggleCourse = useCallback(
    (courseId: string, collegeId: string) => {
      const college = colleges.find((c) => c.id === collegeId);
      if (!college) return;
      const collegeCourseIds = activeCoursesForCollege(college).map((c) => c.id);
      const selected = draftCourseIds.includes(courseId);

      if (selected) {
        const nextCourseIds = draftCourseIds.filter((id) => id !== courseId);
        const stillHasCourses = collegeCourseIds.some((id) => nextCourseIds.includes(id));
        setDraftCourseIds(nextCourseIds);
        if (!stillHasCourses) {
          setDraftCollegeIds((prev) => prev.filter((id) => id !== collegeId));
        }
        return;
      }

      setDraftCourseIds((prev) => [...new Set([...prev, courseId])]);
      setDraftCollegeIds((prev) => (prev.includes(collegeId) ? prev : [...prev, collegeId]));
    },
    [colleges, draftCourseIds],
  );

  const pending = useMemo(() => {
    if (!filter) return draftCollegeIds.length > 0 || draftCourseIds.length > 0;
    const a = [...filter.collegeIds].sort().join();
    const b = [...draftCollegeIds].sort().join();
    const c = [...filter.courseIds].sort().join();
    const d = [...draftCourseIds].sort().join();
    return a !== b || c !== d;
  }, [draftCollegeIds, draftCourseIds, filter]);

  const value = useMemo<ProgramFilterState>(
    () => ({
      filter: canUseFilter && !locked ? filter : null,
      filterReady: Boolean(canUseFilter && !locked && filter),
      canUseFilter: Boolean(canUseFilter && !locked),
      setCollegeIds,
      toggleCollege,
      toggleCourse,
      applyFilter,
      clearFilter,
      draftCollegeIds,
      draftCourseIds,
      pending,
      filterTransitioning,
      filterLabel: filterLabelFrom(colleges, filter),
    }),
    [
      applyFilter,
      canUseFilter,
      clearFilter,
      colleges,
      draftCollegeIds,
      draftCourseIds,
      filter,
      filterTransitioning,
      locked,
      pending,
      setCollegeIds,
      toggleCollege,
      toggleCourse,
    ],
  );

  return <ProgramFilterContext.Provider value={value}>{children}</ProgramFilterContext.Provider>;
}

export function useProgramFilter() {
  const ctx = useContext(ProgramFilterContext);
  if (!ctx) throw new Error('useProgramFilter must be used within ProgramFilterProvider');
  return ctx;
}

/** Stable key for React Query when multi-filter selection changes. */
export function programFilterQueryKey(filter: ProgramFilter | null | undefined): string {
  if (!filter?.collegeIds.length || !filter.courseIds.length) return 'none';
  return `${[...filter.collegeIds].sort().join(',')}|${[...filter.courseIds].sort().join(',')}`;
}

export function ProgramFilterBar({ className }: { className?: string }) {
  const {
    canUseFilter,
    draftCourseIds,
    toggleCollege,
    toggleCourse,
    applyFilter,
    clearFilter,
    pending,
    filterTransitioning,
    filterLabel,
    filter,
  } = useProgramFilter();
  const { colleges, collegesLoading } = useProgramScope();
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  if (!canUseFilter) return null;
  if (collegesLoading) return null;

  const collegesList = activeColleges(colleges);

  function isExpanded(collegeId: string) {
    return expandedIds[collegeId] === true;
  }

  function setExpanded(collegeId: string, open: boolean) {
    setExpandedIds((prev) => ({ ...prev, [collegeId]: open }));
  }

  function onToggleCollege(collegeId: string) {
    const college = colleges.find((c) => c.id === collegeId);
    if (!college) return;
    const { checked } = collegeCourseSelection(college, draftCourseIds);
    toggleCollege(collegeId);
    if (checked !== true) {
      setExpanded(collegeId, true);
    }
  }

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-xl border bg-muted/40 px-2.5 py-2 sm:flex-col sm:items-stretch',
        className,
      )}
    >
      <p className="text-sm font-semibold text-foreground">Program filter</p>
      {filter && filterLabel ? (
        <Badge
          variant="outline"
          className="w-fit max-w-full truncate border-brand-green/25 bg-brand-green/5 px-2.5 py-1 text-xs font-medium text-foreground"
        >
          <Filter className="mr-1 size-3 shrink-0" />
          {filterLabel}
        </Badge>
      ) : null}

      <div className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
        {collegesList.map((college) => {
          const courses = activeCoursesForCollege(college);
          const { checked } = collegeCourseSelection(college, draftCourseIds);
          const expanded = isExpanded(college.id);

          return (
            <div key={college.id} className="min-w-0">
              <div className="flex items-center gap-1">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 text-sm hover:bg-muted/60">
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => onToggleCollege(college.id)}
                    disabled={filterTransitioning || courses.length === 0}
                  />
                  <span className="truncate text-primary">{college.name}</span>
                </label>
                {courses.length > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7 shrink-0"
                    aria-expanded={expanded}
                    aria-label={expanded ? `Collapse ${college.name} courses` : `Expand ${college.name} courses`}
                    disabled={filterTransitioning}
                    onClick={() => setExpanded(college.id, !expanded)}
                  >
                    <ChevronDown
                      className={cn('size-4 text-muted-foreground transition-transform', expanded && 'rotate-180')}
                    />
                  </Button>
                ) : null}
              </div>

              {expanded && courses.length > 0 ? (
                <div className="ml-3 border-l border-border pl-3">
                  <p className="pb-1 pt-0.5 text-xs font-semibold text-foreground">Courses</p>
                  <div className="flex flex-col gap-0.5 pb-1">
                    {courses.map((course) => {
                      const courseChecked = draftCourseIds.includes(course.id);
                      return (
                        <label
                          key={course.id}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 text-sm hover:bg-muted/60"
                        >
                          <Checkbox
                            checked={courseChecked}
                            onCheckedChange={() => toggleCourse(course.id, college.id)}
                            disabled={filterTransitioning}
                          />
                          <span className="truncate text-primary">{course.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="flex w-full gap-2">
        {pending ? (
          <Button
            type="button"
            size="sm"
            className="h-9 min-w-0 flex-1"
            disabled={filterTransitioning}
            onClick={() => void applyFilter()}
          >
            <Check className="size-4" />
            Apply
          </Button>
        ) : null}
        {filter ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-9 min-w-0 flex-1"
            disabled={filterTransitioning}
            onClick={() => void clearFilter()}
          >
            Reset
          </Button>
        ) : null}
      </div>
    </div>
  );
}
