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
import { Check, ChevronsUpDown, Filter } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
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
  toggleCourseName: (courseName: string) => void;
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

function normalizeCourseName(name: string) {
  return name.trim().toLowerCase();
}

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
      key: normalizeCourseName(course.name),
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

function expandByCourseName(
  colleges: CollegeOption[],
  collegeIds: string[],
  courseIds: string[],
  courseName: string,
  selected: boolean,
): ProgramFilter {
  const key = normalizeCourseName(courseName);
  const matches = allActiveCourseEntries(colleges).filter((e) => e.key === key);
  const matchCourseIds = new Set(matches.map((e) => e.courseId));
  const matchCollegeIds = new Set(matches.map((e) => e.collegeId));

  if (selected) {
    return {
      collegeIds: [...new Set([...collegeIds, ...matchCollegeIds])],
      courseIds: [...new Set([...courseIds, ...matchCourseIds])],
    };
  }

  const nextCourseIds = courseIds.filter((id) => !matchCourseIds.has(id));
  const stillNeededColleges = new Set(
    allActiveCourseEntries(colleges)
      .filter((e) => nextCourseIds.includes(e.courseId))
      .map((e) => e.collegeId),
  );
  return {
    collegeIds: collegeIds.filter((id) => stillNeededColleges.has(id)),
    courseIds: nextCourseIds,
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
      const selected = draftCollegeIds.includes(collegeId);
      if (selected) {
        setCollegeIds(draftCollegeIds.filter((id) => id !== collegeId));
        return;
      }
      const college = colleges.find((c) => c.id === collegeId);
      const courseIds = activeCoursesForCollege(college ?? { id: '', name: '', active: true, courses: [] }).map(
        (c) => c.id,
      );
      setDraftCollegeIds([...draftCollegeIds, collegeId]);
      setDraftCourseIds((prev) => [...new Set([...prev, ...courseIds])]);
    },
    [colleges, draftCollegeIds, setCollegeIds],
  );

  const toggleCourseName = useCallback(
    (courseName: string) => {
      const key = normalizeCourseName(courseName);
      const selected = allActiveCourseEntries(colleges).some(
        (e) => e.key === key && draftCourseIds.includes(e.courseId),
      );
      const next = expandByCourseName(colleges, draftCollegeIds, draftCourseIds, courseName, !selected);
      setDraftCollegeIds(next.collegeIds);
      setDraftCourseIds(next.courseIds);
    },
    [colleges, draftCollegeIds, draftCourseIds],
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
      toggleCourseName,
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
      toggleCourseName,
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

function MultiSelectPopover({
  label,
  summary,
  children,
}: {
  label: string;
  summary: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label className="text-xs">{label}</Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 w-full min-w-0 justify-between font-normal"
          >
            <span className="truncate">{summary}</span>
            <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 p-2">
          <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">{children}</div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function ProgramFilterBar({ className }: { className?: string }) {
  const {
    canUseFilter,
    draftCollegeIds,
    draftCourseIds,
    toggleCollege,
    toggleCourseName,
    applyFilter,
    clearFilter,
    pending,
    filterTransitioning,
    filterLabel,
    filter,
  } = useProgramFilter();
  const { colleges, collegesLoading } = useProgramScope();

  if (!canUseFilter) return null;
  if (collegesLoading) return null;

  const collegesList = activeColleges(colleges);
  const courseNames = [
    ...new Map(
      allActiveCourseEntries(colleges)
        .filter((e) => draftCollegeIds.includes(e.collegeId) || draftCollegeIds.length === 0)
        .map((e) => [e.key, e.name]),
    ).entries(),
  ].map(([, name]) => name);

  const collegeSummary =
    draftCollegeIds.length === 0
      ? 'Select colleges'
      : draftCollegeIds.length === collegesList.length
        ? 'All colleges'
        : `${draftCollegeIds.length} selected`;
  const courseSummary =
    draftCourseIds.length === 0
      ? 'Select courses'
      : `${[...new Set(allActiveCourseEntries(colleges).filter((e) => draftCourseIds.includes(e.courseId)).map((e) => e.name))].length} selected`;

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-xl border bg-muted/40 px-2.5 py-2 sm:flex-row sm:flex-wrap sm:items-end',
        className,
      )}
    >
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground sm:pb-1.5">
        <Filter className="size-3.5" />
        Program filter
      </div>
      {filter && filterLabel ? (
        <Badge
          variant="outline"
          className="w-fit max-w-full truncate border-brand-green/25 bg-brand-green/5 px-2.5 py-1 text-sm font-medium text-foreground"
        >
          {filterLabel}
        </Badge>
      ) : null}
      <MultiSelectPopover label="College" summary={collegeSummary}>
        {collegesList.map((college) => {
          const checked = draftCollegeIds.includes(college.id);
          return (
            <label
              key={college.id}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
            >
              <Checkbox
                checked={checked}
                onCheckedChange={() => toggleCollege(college.id)}
                disabled={filterTransitioning}
              />
              <span className="truncate">{college.name}</span>
            </label>
          );
        })}
      </MultiSelectPopover>
      <MultiSelectPopover label="Course" summary={courseSummary}>
        {courseNames.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">Select a college first</p>
        ) : (
          courseNames.map((name) => {
            const key = normalizeCourseName(name);
            const checked = allActiveCourseEntries(colleges).some(
              (e) => e.key === key && draftCourseIds.includes(e.courseId),
            );
            return (
              <label
                key={key}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={() => toggleCourseName(name)}
                  disabled={filterTransitioning}
                />
                <span className="truncate">{name}</span>
              </label>
            );
          })
        )}
      </MultiSelectPopover>
      {pending ? (
        <Button
          type="button"
          size="sm"
          className="h-9 shrink-0"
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
          className="h-9 shrink-0"
          disabled={filterTransitioning}
          onClick={() => void clearFilter()}
        >
          Reset
        </Button>
      ) : null}
    </div>
  );
}
