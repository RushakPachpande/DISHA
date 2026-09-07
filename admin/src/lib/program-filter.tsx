import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
import { useAuth } from '@/hooks/use-auth';
import { isCourseScopedAdmin } from '@/lib/auth-utils';
import { bindProgramFilter } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';
import { useProgramScope } from '@/hooks/use-program-scope';
import { ProgramFilterContext, useProgramFilter } from '@/hooks/use-program-filter';
import { useProgramWindow } from '@/lib/program-window';
import { invalidateAfterProgramChange } from '@/lib/query-client';
import {
  PROGRAM_FILTER_PANEL_STORAGE_KEY,
  type ProgramFilter,
  type ProgramFilterState,
} from '@/lib/program-filter-types';
import {
  buildCourseGroups,
  courseNameForFilter,
  defaultFilter,
  filterLabelFrom,
  filterFromOfferings,
  findValidFilter,
  getProgramFilterSnapshot,
  primaryLabelFrom,
  primaryOffering,
  readStoredFilter,
  sameFilter,
  setFilterSnapshot,
  writeStoredFilter,
} from '@/lib/program-filter-utils';
import { cn } from '@/lib/utils';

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
      const ids = next ? [...next.collegeIds] : [];
      setDraftCollegeIds((prev) => {
        if (prev.length === ids.length && prev.every((id, i) => id === ids[i])) return prev;
        return ids;
      });
    },
    [colleges],
  );

  const commitFilter = useCallback(
    async (next: ProgramFilter | null) => {
      if (!next) return;
      const primary = primaryOffering(next, colleges);
      const filterChanged = !sameFilter(next, filter);
      const scopeMatchesPrimary =
        Boolean(primary) &&
        scope?.collegeId === primary?.collegeId &&
        scope?.courseId === primary?.courseId;

      if (!filterChanged && scopeMatchesPrimary) {
        syncDraftFromFilter(next);
        return;
      }

      setFilterTransitioning(true);
      try {
        if (filterChanged) {
          setFilter(next);
          setFilterSnapshot(next);
          writeStoredFilter(next);
        }
        syncDraftFromFilter(next);
        let scopeChanged = false;
        if (primary) {
          scopeChanged = await applyScope(
            { collegeId: primary.collegeId, courseId: primary.courseId },
            { invalidate: false, showTransition: false },
          );
        }
        if (filterChanged || scopeChanged) {
          await invalidateAfterProgramChange(qc);
        }
      } finally {
        setFilterTransitioning(false);
      }
    },
    [applyScope, colleges, filter, qc, scope, syncDraftFromFilter],
  );

  useEffect(() => {
    if (locked && user?.collegeId && user.courseId) {
      const forced: ProgramFilter = {
        collegeIds: [user.collegeId],
        courseIds: [user.courseId],
      };
      if (!sameFilter(forced, filter)) {
        setFilter(forced);
        setFilterSnapshot(forced);
        writeStoredFilter(forced);
        syncDraftFromFilter(forced);
      } else if (draftCourseName == null) {
        syncDraftFromFilter(forced);
      }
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
  const { colleges, collegesLoading, scopeLocked, scopeLabel } = useProgramScope();
  const { data: programWindow } = useProgramWindow();
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [panelOpen, setPanelOpen] = useState(readPanelOpen);
  const locked = isCourseScopedAdmin(user) || scopeLocked;
  const groups = useMemo(() => buildCourseGroups(colleges), [colleges]);

  const expandCourseKey = (
    draftCourseName ?? courseNameForFilter(colleges, filter) ?? ''
  )
    .trim()
    .toLowerCase();

  useEffect(() => {
    if (!expandCourseKey) return;
    setExpandedKeys((prev) =>
      prev[expandCourseKey] ? prev : { ...prev, [expandCourseKey]: true },
    );
  }, [expandCourseKey]);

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
            panelOpen && 'rotate-180',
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
          {filter && filter.collegeIds.length > 1 && (scopeLabel || primaryLabel) ? (
            <p
              className="mt-1 truncate text-[11px] font-medium text-brand-green"
              title={scopeLabel ? `Editing: ${scopeLabel}` : primaryLabel}
            >
              {scopeLabel ? `Editing: ${scopeLabel}` : primaryLabel}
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
                  variant="outline"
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
