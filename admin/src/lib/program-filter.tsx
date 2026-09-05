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
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  GraduationCap,
  Lock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { bindProgramFilter } from '@/lib/api';
import { isCourseScopedAdmin, useAuth } from '@/lib/auth';
import { formatDisplayDate } from '@/lib/format-datetime';
import { type CollegeOption, useProgramScope } from '@/lib/program-scope';
import { cn } from '@/lib/utils';

export const PROGRAM_FILTER_STORAGE_KEY = 'disha.admin.programFilter';
export const PROGRAM_FILTER_PANEL_STORAGE_KEY = 'disha.admin.programFilterPanelOpen';

/** Multi-college under one course name; courseIds are per-college course row UUIDs. */
export type ProgramFilter = {
  collegeIds: string[];
  courseIds: string[];
};

type CourseOffering = {
  collegeId: string;
  collegeName: string;
  courseId: string;
};

type CourseGroup = {
  /** Canonical display name (first offering’s name). */
  name: string;
  /** Lowercased trim key for grouping. */
  key: string;
  offerings: CourseOffering[];
};

type ProgramFilterState = {
  filter: ProgramFilter | null;
  filterReady: boolean;
  canUseFilter: boolean;
  draftCourseName: string | null;
  draftCollegeIds: string[];
  setDraftCourseName: (name: string) => void;
  /** Switch course type (discards previous) and commit all colleges under it. */
  selectCourseType: (courseName: string) => Promise<void>;
  /** Switch to a course type (if needed) and toggle/select a college under it. */
  selectCollegeUnderCourse: (courseName: string, collegeId: string) => Promise<void>;
  toggleCollege: (collegeId: string) => void;
  applyFilter: () => Promise<void>;
  resetFilter: () => Promise<void>;
  pending: boolean;
  filterTransitioning: boolean;
  filterLabel: string;
  primaryLabel: string;
};

const ProgramFilterContext = createContext<ProgramFilterState | null>(null);

let filterSnapshot: ProgramFilter | null = null;

export function getProgramFilterSnapshot(): ProgramFilter | null {
  return filterSnapshot;
}

function setFilterSnapshot(filter: ProgramFilter | null) {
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

function filterFromOfferings(offerings: CourseOffering[]): ProgramFilter | null {
  if (offerings.length === 0) return null;
  const sorted = [...offerings].sort((a, b) => a.collegeName.localeCompare(b.collegeName));
  return {
    collegeIds: sorted.map((o) => o.collegeId),
    courseIds: sorted.map((o) => o.courseId),
  };
}

function primaryOffering(filter: ProgramFilter, colleges: CollegeOption[]): CourseOffering | null {
  const groups = buildCourseGroups(colleges);
  const offerings = groups.flatMap((g) => g.offerings);
  const selected = offerings.filter(
    (o) => filter.collegeIds.includes(o.collegeId) && filter.courseIds.includes(o.courseId),
  );
  if (selected.length === 0) return null;
  selected.sort((a, b) => a.collegeName.localeCompare(b.collegeName));
  return selected[0]!;
}

function courseNameForFilter(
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

function findValidFilter(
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

function defaultFilter(colleges: CollegeOption[]): ProgramFilter | null {
  const groups = buildCourseGroups(colleges);
  const first = groups[0];
  if (!first) return null;
  return filterFromOfferings(first.offerings);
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

function filterLabelFrom(colleges: CollegeOption[], filter: ProgramFilter | null) {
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

function primaryLabelFrom(colleges: CollegeOption[], filter: ProgramFilter | null) {
  if (!filter || filter.collegeIds.length <= 1) return '';
  const primary = primaryOffering(filter, colleges);
  if (!primary) return '';
  return `Editing: ${primary.collegeName}`;
}

function sameFilter(a: ProgramFilter | null, b: ProgramFilter | null) {
  if (!a || !b) return a === b;
  const ac = [...a.collegeIds].sort().join();
  const bc = [...b.collegeIds].sort().join();
  const aq = [...a.courseIds].sort().join();
  const bq = [...b.courseIds].sort().join();
  return ac === bc && aq === bq;
}

export function ProgramFilterProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { colleges, collegesLoading, scope, applyScope, scopeLocked, scopeTransitioning } =
    useProgramScope();
  const initialized = useRef(false);
  const locked = isCourseScopedAdmin(user);
  const canChange = !locked && !scopeLocked;

  const [filter, setFilter] = useState<ProgramFilter | null>(() => {
    const stored = readStoredFilter();
    setFilterSnapshot(stored);
    return stored;
  });
  const [draftCourseName, setDraftCourseNameState] = useState<string | null>(null);
  const [draftCollegeIds, setDraftCollegeIds] = useState<string[]>([]);
  const [filterTransitioning, setFilterTransitioning] = useState(false);

  const groups = useMemo(() => buildCourseGroups(colleges), [colleges]);

  useEffect(() => {
    bindProgramFilter(getProgramFilterSnapshot);
  }, []);

  const syncDraftFromFilter = useCallback(
    (next: ProgramFilter | null) => {
      const name = courseNameForFilter(colleges, next);
      setDraftCourseNameState(name);
      setDraftCollegeIds(next ? [...next.collegeIds] : []);
    },
    [colleges],
  );

  const commitFilter = useCallback(
    async (next: ProgramFilter | null) => {
      if (!next) return;
      setFilterTransitioning(true);
      try {
        setFilter(next);
        setFilterSnapshot(next);
        writeStoredFilter(next);
        syncDraftFromFilter(next);
        const primary = primaryOffering(next, colleges);
        if (primary) {
          await applyScope({ collegeId: primary.collegeId, courseId: primary.courseId });
        }
        await qc.invalidateQueries({ refetchType: 'active' });
      } finally {
        setFilterTransitioning(false);
      }
    },
    [applyScope, colleges, qc, syncDraftFromFilter],
  );

  useEffect(() => {
    if (locked && user?.collegeId && user.courseId) {
      const forced: ProgramFilter = {
        collegeIds: [user.collegeId],
        courseIds: [user.courseId],
      };
      setFilter(forced);
      setFilterSnapshot(forced);
      writeStoredFilter(forced);
      syncDraftFromFilter(forced);
      return;
    }
    if (collegesLoading) return;

    const fromScope =
      scope?.collegeId && scope.courseId
        ? { collegeIds: [scope.collegeId], courseIds: [scope.courseId] }
        : null;
    const valid =
      findValidFilter(colleges, filter) ??
      findValidFilter(colleges, fromScope) ??
      defaultFilter(colleges);

    if (!sameFilter(valid, filter)) {
      setFilter(valid);
      setFilterSnapshot(valid);
      writeStoredFilter(valid);
      syncDraftFromFilter(valid);
    } else if (draftCourseName == null && valid) {
      syncDraftFromFilter(valid);
    }
  }, [
    colleges,
    collegesLoading,
    draftCourseName,
    filter,
    locked,
    scope,
    syncDraftFromFilter,
    user?.collegeId,
    user?.courseId,
  ]);

  useEffect(() => {
    if (locked || initialized.current || collegesLoading) return;
    initialized.current = true;
    const fromScope =
      scope?.collegeId && scope.courseId
        ? { collegeIds: [scope.collegeId], courseIds: [scope.courseId] }
        : null;
    const next =
      findValidFilter(colleges, readStoredFilter()) ??
      findValidFilter(colleges, fromScope) ??
      defaultFilter(colleges);
    if (!next) return;
    void commitFilter(next);
  }, [colleges, collegesLoading, commitFilter, locked, scope]);

  const setDraftCourseName = useCallback(
    (name: string) => {
      if (!canChange) return;
      const group = groups.find((g) => g.name === name);
      if (!group) return;
      setDraftCourseNameState(name);
      // Switching course type discards other courses and selects all colleges under the new type.
      setDraftCollegeIds(group.offerings.map((o) => o.collegeId));
    },
    [canChange, groups],
  );

  const toggleCollege = useCallback(
    (collegeId: string) => {
      if (!canChange || !draftCourseName) return;
      const group = groups.find((g) => g.name === draftCourseName);
      if (!group?.offerings.some((o) => o.collegeId === collegeId)) return;
      setDraftCollegeIds((prev) => {
        if (prev.includes(collegeId)) {
          const next = prev.filter((id) => id !== collegeId);
          return next.length === 0 ? prev : next;
        }
        return [...prev, collegeId];
      });
    },
    [canChange, draftCourseName, groups],
  );

  const applyFilter = useCallback(async () => {
    if (!canChange || !draftCourseName) return;
    const group = groups.find((g) => g.name === draftCourseName);
    if (!group) return;
    const selected = group.offerings.filter((o) => draftCollegeIds.includes(o.collegeId));
    const next = filterFromOfferings(selected);
    if (!next) return;
    await commitFilter(next);
  }, [canChange, commitFilter, draftCollegeIds, draftCourseName, groups]);

  /** Switch to another course type and commit immediately (discards previous course selection). */
  const selectCourseType = useCallback(
    async (courseName: string) => {
      if (!canChange) return;
      const group = groups.find((g) => g.name === courseName);
      if (!group) return;
      const next = filterFromOfferings(group.offerings);
      if (!next) return;
      setDraftCourseNameState(courseName);
      setDraftCollegeIds(group.offerings.map((o) => o.collegeId));
      await commitFilter(next);
    },
    [canChange, commitFilter, groups],
  );

  /**
   * Toggle a college under a course. Selecting a college under a different course
   * switches type, discards the previous course, and commits that single college.
   * Toggles within the active course stay as draft until Apply.
   */
  const selectCollegeUnderCourse = useCallback(
    async (courseName: string, collegeId: string) => {
      if (!canChange) return;
      const group = groups.find((g) => g.name === courseName);
      if (!group?.offerings.some((o) => o.collegeId === collegeId)) return;

      if (draftCourseName !== courseName) {
        const offering = group.offerings.find((o) => o.collegeId === collegeId);
        if (!offering) return;
        const next = filterFromOfferings([offering]);
        if (!next) return;
        setDraftCourseNameState(courseName);
        setDraftCollegeIds([collegeId]);
        await commitFilter(next);
        return;
      }

      setDraftCollegeIds((prev) => {
        if (prev.includes(collegeId)) {
          const next = prev.filter((id) => id !== collegeId);
          return next.length === 0 ? prev : next;
        }
        return [...prev, collegeId];
      });
    },
    [canChange, commitFilter, draftCourseName, groups],
  );

  const resetFilter = useCallback(async () => {
    if (!canChange) return;
    const next = defaultFilter(colleges);
    if (!next) return;
    await commitFilter(next);
  }, [canChange, colleges, commitFilter]);

  const pending = useMemo(() => {
    if (!filter || !draftCourseName) return false;
    const group = groups.find((g) => g.name === draftCourseName);
    if (!group) return false;
    const selected = group.offerings.filter((o) => draftCollegeIds.includes(o.collegeId));
    const draft = filterFromOfferings(selected);
    return !sameFilter(draft, filter);
  }, [draftCollegeIds, draftCourseName, filter, groups]);

  const value = useMemo<ProgramFilterState>(
    () => ({
      filter,
      filterReady: Boolean(filter),
      canUseFilter: canChange,
      draftCourseName,
      draftCollegeIds,
      setDraftCourseName,
      selectCourseType,
      selectCollegeUnderCourse,
      toggleCollege,
      applyFilter,
      resetFilter,
      pending,
      filterTransitioning: filterTransitioning || scopeTransitioning,
      filterLabel: filterLabelFrom(colleges, filter),
      primaryLabel: primaryLabelFrom(colleges, filter),
    }),
    [
      applyFilter,
      canChange,
      colleges,
      draftCollegeIds,
      draftCourseName,
      filter,
      filterTransitioning,
      pending,
      resetFilter,
      scopeTransitioning,
      selectCollegeUnderCourse,
      selectCourseType,
      setDraftCourseName,
      toggleCollege,
    ],
  );

  return <ProgramFilterContext.Provider value={value}>{children}</ProgramFilterContext.Provider>;
}

export function useProgramFilter() {
  const ctx = useContext(ProgramFilterContext);
  if (!ctx) throw new Error('useProgramFilter must be used within ProgramFilterProvider');
  return ctx;
}

/** Stable key for React Query when program selection changes. */
export function programFilterQueryKey(filter: ProgramFilter | null | undefined): string {
  if (!filter?.collegeIds.length || !filter.courseIds.length) return 'none';
  return `${[...filter.collegeIds].sort().join(',')}|${[...filter.courseIds].sort().join(',')}`;
}

function readPanelOpen(): boolean {
  try {
    const raw = localStorage.getItem(PROGRAM_FILTER_PANEL_STORAGE_KEY);
    if (raw === null) return true;
    return raw === '1' || raw === 'true';
  } catch {
    return true;
  }
}

function writePanelOpen(open: boolean) {
  try {
    localStorage.setItem(PROGRAM_FILTER_PANEL_STORAGE_KEY, open ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export function ProgramFilterBar({ className }: { className?: string }) {
  const { user } = useAuth();
  const {
    canUseFilter,
    draftCourseName,
    draftCollegeIds,
    selectCollegeUnderCourse,
    applyFilter,
    resetFilter,
    pending,
    filterTransitioning,
    filterLabel,
    primaryLabel,
    filter,
  } = useProgramFilter();
  const { colleges, collegesLoading, programWindow, scopeLocked } = useProgramScope();
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [panelOpen, setPanelOpen] = useState(readPanelOpen);
  const locked = isCourseScopedAdmin(user) || scopeLocked;
  const groups = useMemo(() => buildCourseGroups(colleges), [colleges]);

  useEffect(() => {
    const name = draftCourseName ?? courseNameForFilter(colleges, filter);
    if (!name) return;
    const key = normalizeCourseName(name);
    setExpandedKeys((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, [colleges, draftCourseName, filter]);

  function togglePanel() {
    setPanelOpen((prev) => {
      const next = !prev;
      writePanelOpen(next);
      return next;
    });
  }

  function toggleCourseExpand(groupKey: string) {
    setExpandedKeys((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  }

  function expandAllCourses() {
    const next: Record<string, boolean> = {};
    for (const group of groups) next[group.key] = true;
    setExpandedKeys(next);
  }

  function collapseAllCourses() {
    const next: Record<string, boolean> = {};
    for (const group of groups) next[group.key] = false;
    setExpandedKeys(next);
  }

  if (collegesLoading) {
    return (
      <div className={cn('space-y-2', className)}>
        <div className="h-3 w-16 animate-pulse rounded bg-muted" />
        <div className="h-16 animate-pulse rounded-lg bg-muted/80" />
      </div>
    );
  }

  const activeName = draftCourseName ?? courseNameForFilter(colleges, filter);
  const windowLabel =
    programWindow?.start || programWindow?.end
      ? `${programWindow.start ? formatDisplayDate(programWindow.start) : '—'} – ${programWindow.end ? formatDisplayDate(programWindow.end) : '—'}`
      : null;

  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)}>
      <button
        type="button"
        className="flex w-full items-center gap-2 rounded-md px-0.5 py-0.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-expanded={panelOpen}
        aria-controls="program-filter-panel"
        onClick={togglePanel}
      >
        <p className="min-w-0 flex-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Program
        </p>
        {locked ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
            <Lock className="size-3" aria-hidden />
            Locked
          </span>
        ) : null}
        <ChevronDown
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground transition-transform duration-200',
            !panelOpen && '-rotate-90',
          )}
          aria-hidden
        />
      </button>

      {filterLabel ? (
        <div
          className={cn(
            'rounded-lg border border-brand-green/30 bg-linear-to-br from-brand-green/10 to-brand-green/5 px-2.5 py-2 shadow-xs',
            !panelOpen && 'ring-1 ring-brand-green/20',
          )}
        >
          <p className="text-[13px] font-semibold leading-snug text-foreground" title={filterLabel}>
            <span className="line-clamp-2 wrap-break-word">{filterLabel}</span>
          </p>
          {primaryLabel ? (
            <p
              className="mt-1 truncate text-[11px] font-medium text-brand-green"
              title={primaryLabel}
            >
              {primaryLabel}
            </p>
          ) : null}
          {windowLabel ? (
            <p
              className="mt-0.5 truncate text-[11px] tabular-nums text-muted-foreground"
              title={windowLabel}
            >
              {windowLabel}
            </p>
          ) : null}
        </div>
      ) : null}

      {panelOpen ? (
        <div id="program-filter-panel" className="flex min-w-0 flex-col gap-2.5">
          {groups.length > 0 ? (
            <div className="flex w-full items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 min-w-0 flex-1 gap-1 px-2 text-[11px] font-medium"
                disabled={filterTransitioning}
                onClick={expandAllCourses}
              >
                <ChevronsUpDown className="size-3.5 shrink-0" aria-hidden />
                Expand all
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 min-w-0 flex-1 gap-1 px-2 text-[11px] font-medium"
                disabled={filterTransitioning}
                onClick={collapseAllCourses}
              >
                <ChevronsDownUp className="size-3.5 shrink-0" aria-hidden />
                Collapse all
              </Button>
            </div>
          ) : null}

          <div
            className={cn(
              'flex max-h-[min(22rem,50vh)] flex-col gap-0.5 overflow-y-auto rounded-lg border bg-card/60 p-1',
              filterTransitioning && 'pointer-events-none opacity-70',
            )}
            aria-label="Expand a course, then select colleges"
          >
            {groups.length === 0 ? (
              <p className="px-2 py-3 text-xs text-muted-foreground">No active courses yet.</p>
            ) : (
              groups.map((group) => {
                const expanded = expandedKeys[group.key] === true;
                const isActiveType = activeName === group.name;
                const selectedCount = isActiveType
                  ? group.offerings.filter((o) => draftCollegeIds.includes(o.collegeId)).length
                  : 0;

                return (
                  <div key={group.key} className="min-w-0">
                    <button
                      type="button"
                      className={cn(
                        'flex w-full items-center gap-1.5 rounded-md px-1.5 py-2 text-left text-sm transition-colors',
                        'hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        isActiveType && 'bg-brand-green/10 ring-1 ring-brand-green/25',
                      )}
                      aria-expanded={expanded}
                      aria-label={
                        expanded
                          ? `Collapse colleges for ${group.name}`
                          : `Expand colleges for ${group.name}`
                      }
                      onClick={() => toggleCourseExpand(group.key)}
                    >
                      <ChevronRight
                        className={cn(
                          'size-3.5 shrink-0 text-muted-foreground transition-transform duration-200',
                          expanded && 'rotate-90',
                        )}
                        aria-hidden
                      />
                      <GraduationCap
                        className={cn(
                          'size-3.5 shrink-0',
                          isActiveType ? 'text-brand-green' : 'text-muted-foreground',
                        )}
                        aria-hidden
                      />
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate font-medium',
                          isActiveType ? 'text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        {group.name}
                      </span>
                      <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                        {isActiveType
                          ? `${selectedCount}/${group.offerings.length}`
                          : group.offerings.length}
                      </span>
                    </button>

                    {expanded && group.offerings.length > 0 ? (
                      <div className="relative ml-3.5 space-y-0.5 border-l border-border/80 py-0.5 pl-2.5">
                        {group.offerings.map((offering) => {
                          const checked =
                            isActiveType && draftCollegeIds.includes(offering.collegeId);
                          return (
                            <label
                              key={offering.courseId}
                              className={cn(
                                'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors',
                                checked
                                  ? 'bg-brand-green/10 text-foreground'
                                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                                (locked || !canUseFilter) && 'cursor-default opacity-70',
                              )}
                            >
                              <Checkbox
                                checked={checked}
                                disabled={locked || !canUseFilter || filterTransitioning}
                                onCheckedChange={() => {
                                  void selectCollegeUnderCourse(group.name, offering.collegeId);
                                  setExpandedKeys((prev) => ({ ...prev, [group.key]: true }));
                                }}
                              />
                              <span
                                className={cn('min-w-0 flex-1 truncate', checked && 'font-medium')}
                              >
                                {offering.collegeName}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>

          {canUseFilter && !locked ? (
            <div className="flex w-full gap-2">
              {pending ? (
                <Button
                  type="button"
                  size="sm"
                  className="h-9 min-w-0 flex-1"
                  disabled={filterTransitioning || draftCollegeIds.length === 0}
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
                  onClick={() => void resetFilter()}
                >
                  Reset
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
