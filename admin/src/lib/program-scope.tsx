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
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, GraduationCap } from 'lucide-react';
import { BrandLoading } from '@/components/brand';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { bindProgramScope, api } from '@/lib/api';
import { isCourseScopedAdmin, useAuth } from '@/lib/auth';
import { formatDisplayDate } from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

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

type StoredScope = ProgramScope;

type ProgramWindow = { start: string | null; end: string | null };

let scopeSnapshot: ProgramScope | null = null;

export function getProgramScopeSnapshot(): ProgramScope | null {
  return scopeSnapshot;
}

function readStoredScope(): StoredScope | null {
  try {
    const raw = localStorage.getItem(PROGRAM_SCOPE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredScope;
    if (!parsed?.collegeId || !parsed?.courseId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredScope(scope: ProgramScope | null) {
  if (!scope) {
    localStorage.removeItem(PROGRAM_SCOPE_STORAGE_KEY);
    return;
  }
  localStorage.setItem(PROGRAM_SCOPE_STORAGE_KEY, JSON.stringify(scope));
}

function setScopeSnapshot(scope: ProgramScope | null) {
  scopeSnapshot = scope;
}

const bootScope = readStoredScope();
setScopeSnapshot(bootScope);
bindProgramScope(getProgramScopeSnapshot);

function findValidScope(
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

function formatProgramDate(value: string | null | undefined) {
  return value ? formatDisplayDate(value) : 'Not set';
}

function ProgramWindowFields({
  programWindow,
  labelClassName,
}: {
  programWindow: ProgramWindow | undefined;
  labelClassName?: string;
}) {
  return (
    <div className="flex items-stretch gap-2">
      <div className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
        <Label className={labelClassName}>Start Date</Label>
        <p className="text-[11px] leading-snug text-muted-foreground">{formatProgramDate(programWindow?.start)}</p>
      </div>
      <span className="self-center text-sm text-muted-foreground/50" aria-hidden>
        |
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
        <Label className={labelClassName}>End Date</Label>
        <p className="text-[11px] leading-snug text-muted-foreground">{formatProgramDate(programWindow?.end)}</p>
      </div>
    </div>
  );
}

type ProgramScopeState = {
  colleges: CollegeOption[];
  collegesLoading: boolean;
  collegesError: boolean;
  scope: ProgramScope | null;
  scopeReady: boolean;
  scopeTransitioning: boolean;
  scopeLocked: boolean;
  programWindow: ProgramWindow | undefined;
  programWindowLabel: string;
  collegeId: string;
  courseId: string;
  scopeLabel: string;
  setCollegeId: (collegeId: string) => void;
  setCourseId: (courseId: string) => void;
  applyScope: (override?: { collegeId: string; courseId: string }) => Promise<void>;
  refreshColleges: () => void;
};

const ProgramScopeContext = createContext<ProgramScopeState | null>(null);

export function ProgramScopeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const initialized = useRef(false);
  const lockedScope =
    isCourseScopedAdmin(user) && user?.collegeId && user.courseId
      ? { collegeId: user.collegeId, courseId: user.courseId }
      : null;
  const scopeLocked = Boolean(lockedScope);
  const [draftCollegeId, setDraftCollegeId] = useState('');
  const [draftCourseId, setDraftCourseId] = useState('');
  const [scopeTransitioning, setScopeTransitioning] = useState(false);
  const [scope, setScope] = useState<ProgramScope | null>(() => {
    if (lockedScope) {
      setScopeSnapshot(lockedScope);
      return lockedScope;
    }
    const stored = readStoredScope();
    setScopeSnapshot(stored);
    return stored;
  });

  const collegesQuery = useQuery({
    queryKey: ['colleges-scope'],
    queryFn: () => api<{ colleges: CollegeOption[] }>('/api/colleges/all'),
    staleTime: 30_000,
  });

  const colleges = collegesQuery.data?.colleges ?? [];

  const programWindowQuery = useQuery({
    queryKey: ['program-window', scope?.courseId],
    queryFn: () => api<ProgramWindow>('/api/reports/program-window'),
    enabled: Boolean(scope?.courseId),
    staleTime: 60_000,
  });

  useEffect(() => {
    bindProgramScope(getProgramScopeSnapshot);
  }, []);

  useEffect(() => {
    if (!lockedScope) return;
    setScope(lockedScope);
    setScopeSnapshot(lockedScope);
    writeStoredScope(lockedScope);
    setDraftCollegeId(lockedScope.collegeId);
    setDraftCourseId(lockedScope.courseId);
  }, [lockedScope?.collegeId, lockedScope?.courseId]);

  useEffect(() => {
    if (lockedScope) return;
    if (collegesQuery.isLoading) return;
    const valid = findValidScope(colleges, scope);
    if (valid?.collegeId !== scope?.collegeId || valid?.courseId !== scope?.courseId) {
      setScope(valid);
      setScopeSnapshot(valid);
      writeStoredScope(valid);
    }
  }, [colleges, collegesQuery.isLoading, scope, lockedScope]);

  useEffect(() => {
    if (lockedScope) return;
    if (initialized.current) return;
    initialized.current = true;
    const stored = readStoredScope();
    const valid = findValidScope(colleges, stored);
    if (valid) {
      setScope(valid);
      setScopeSnapshot(valid);
      setDraftCollegeId(valid.collegeId);
      setDraftCourseId(valid.courseId);
    } else if (colleges.length > 0) {
      const firstCollege = colleges.find((c) => c.active) ?? colleges[0];
      const firstCourse = firstCollege?.courses.find((c) => c.active);
      if (firstCollege && firstCourse) {
        setDraftCollegeId(firstCollege.id);
        setDraftCourseId(firstCourse.id);
      }
    }
  }, [colleges, lockedScope]);

  useEffect(() => {
    if (scope) {
      setDraftCollegeId(scope.collegeId);
      setDraftCourseId(scope.courseId);
    }
  }, [scope]);

  const applyScope = useCallback(
    async (override?: { collegeId: string; courseId: string }) => {
      if (scopeLocked) return;
      const collegeId = override?.collegeId ?? draftCollegeId;
      const courseId = override?.courseId ?? draftCourseId;
      if (override) {
        setDraftCollegeId(collegeId);
        setDraftCourseId(courseId);
      }
      const next = findValidScope(colleges, { collegeId, courseId });
      if (!next) return;
      setScopeTransitioning(true);
      try {
        setScope(next);
        setScopeSnapshot(next);
        writeStoredScope(next);
        await qc.invalidateQueries({ refetchType: 'active' });
      } finally {
        setScopeTransitioning(false);
      }
    },
    [colleges, draftCollegeId, draftCourseId, qc, scopeLocked],
  );

  const setCollegeId = useCallback(
    (collegeId: string) => {
      if (scopeLocked) return;
      setDraftCollegeId(collegeId);
      const college = colleges.find((c) => c.id === collegeId);
      const firstCourse = college?.courses.find((c) => c.active) ?? college?.courses[0];
      setDraftCourseId(firstCourse?.id ?? '');
    },
    [colleges, scopeLocked],
  );

  const scopeLabel = useMemo(() => {
    if (!scope) return '';
    const college = colleges.find((c) => c.id === scope.collegeId);
    const course = college?.courses.find((c) => c.id === scope.courseId);
    if (!college || !course) return '';
    return `${college.name} · ${course.name}`;
  }, [colleges, scope]);

  const programWindowLabel = useMemo(() => {
    const window = programWindowQuery.data;
    if (!window?.start || !window?.end) return 'Dates not set';
    return `${formatDisplayDate(window.start)} – ${formatDisplayDate(window.end)}`;
  }, [programWindowQuery.data]);

  const value = useMemo<ProgramScopeState>(
    () => ({
      colleges,
      collegesLoading: collegesQuery.isLoading,
      collegesError: collegesQuery.isError,
      scope,
      scopeReady: Boolean(scope),
      scopeTransitioning,
      scopeLocked,
      programWindow: programWindowQuery.data,
      programWindowLabel,
      collegeId: draftCollegeId,
      courseId: draftCourseId,
      scopeLabel,
      setCollegeId,
      setCourseId: scopeLocked ? () => undefined : setDraftCourseId,
      applyScope,
      refreshColleges: () => {
        void collegesQuery.refetch();
      },
    }),
    [
      colleges,
      collegesQuery,
      scope,
      scopeTransitioning,
      scopeLocked,
      programWindowQuery.data,
      programWindowLabel,
      draftCollegeId,
      draftCourseId,
      scopeLabel,
      setCollegeId,
      applyScope,
    ],
  );

  return <ProgramScopeContext.Provider value={value}>{children}</ProgramScopeContext.Provider>;
}

export function useProgramScope() {
  const ctx = useContext(ProgramScopeContext);
  if (!ctx) throw new Error('useProgramScope must be used within ProgramScopeProvider');
  return ctx;
}

function activeCourses(college: CollegeOption | undefined) {
  return college?.courses.filter((c) => c.active) ?? college?.courses ?? [];
}

export function ProgramScopeSelector({ placement = 'inline' }: { placement?: 'inline' | 'sidebar' }) {
  const { user } = useAuth();
  const {
    colleges,
    collegesLoading,
    collegeId,
    courseId,
    scopeLabel,
    programWindow,
    programWindowLabel,
    setCollegeId,
    setCourseId,
    applyScope,
    scope,
    scopeTransitioning,
  } = useProgramScope();

  const selectedCollege = colleges.find((c) => c.id === collegeId);
  const courses = activeCourses(selectedCollege);
  const pending = scope?.collegeId !== collegeId || scope?.courseId !== courseId;
  const isSidebar = placement === 'sidebar';
  const locked = isCourseScopedAdmin(user);

  if (collegesLoading) {
    return isSidebar ? (
      <p className="text-xs text-muted-foreground">Loading programs…</p>
    ) : null;
  }

  if (locked) {
    const label =
      scopeLabel ||
      (user?.collegeName && user?.courseName ? `${user.collegeName} · ${user.courseName}` : 'Assigned course');
    return (
      <div className={cn('space-y-1', isSidebar && 'text-xs')}>
        <p className="font-medium">{label}</p>
        <p className="text-muted-foreground">Locked to your assigned college–course</p>
        {programWindow ? (
          <ProgramWindowFields
            programWindow={programWindow}
            labelClassName="text-[10px] uppercase tracking-wide text-muted-foreground"
          />
        ) : null}
      </div>
    );
  }

  const selects = (
    <>
      <div className={cn('flex min-w-0 flex-col gap-1', isSidebar && 'gap-1.5')}>
        <Label htmlFor="program-college" className={isSidebar ? 'text-xs' : undefined}>
          College
        </Label>
        <Select value={collegeId || undefined} onValueChange={setCollegeId}>
          <SelectTrigger id="program-college" className="h-9 w-full min-w-0">
            <SelectValue placeholder="College" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {colleges
                .filter((c) => c.active)
                .map((college) => (
                  <SelectItem key={college.id} value={college.id}>
                    {college.name}
                  </SelectItem>
                ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <div className={cn('flex min-w-0 flex-col gap-1', isSidebar && 'gap-1.5')}>
        <Label htmlFor="program-course" className={isSidebar ? 'text-xs' : undefined}>
          Course
        </Label>
        <Select value={courseId || undefined} onValueChange={setCourseId} disabled={!collegeId || courses.length === 0}>
          <SelectTrigger id="program-course" className="h-9 w-full min-w-0">
            <SelectValue placeholder="Course" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {courses.map((course) => (
                <SelectItem key={course.id} value={course.id}>
                  {course.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
    </>
  );

  const applyControl = pending ? (
    <Button
      type="button"
      size="sm"
      className={cn('h-9 shrink-0 press-scale', isSidebar && 'w-full')}
      disabled={scopeTransitioning}
      onClick={() => void applyScope()}
    >
      <Check className="size-4" />
      Apply
    </Button>
  ) : !isSidebar && scopeLabel ? (
    <Badge variant="secondary" className="max-w-full truncate font-normal">
      {scopeLabel}
    </Badge>
  ) : null;

  if (isSidebar) {
    return (
      <div className="flex w-full min-w-0 flex-col gap-3">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Program scope</p>
        <div className="flex flex-col gap-2">{selects}</div>
        {applyControl}
        {scopeLabel ? <ProgramWindowFields programWindow={programWindow} labelClassName="text-xs" /> : null}
      </div>
    );
  }

  if (placement === 'inline') {
    return (
      <div className="flex min-w-0 max-w-full flex-col gap-1.5 rounded-xl border bg-muted/40 px-2.5 py-2 sm:max-w-md">
        <div className="grid min-w-0 grid-cols-2 items-end gap-2">{selects}</div>
        <div className="flex shrink-0 items-center gap-2">{applyControl}</div>
        {scopeLabel ? (
          <p className="truncate text-[11px] text-muted-foreground" title={programWindowLabel}>
            {programWindowLabel}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">Program scope</p>
        {scopeLabel ? <p className="text-xs text-muted-foreground">{scopeLabel}</p> : null}
        <p className="text-xs text-muted-foreground">{programWindowLabel}</p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="grid min-w-0 grid-cols-2 gap-2">{selects}</div>
        {applyControl}
      </div>
    </div>
  );
}

export function ProgramScopeGate({ children }: { children: ReactNode }) {
  const { scopeReady, collegesLoading, colleges, collegesError } = useProgramScope();

  if (collegesLoading) return <BrandLoading />;

  if (scopeReady) return <>{children}</>;

  const hasCourses = colleges.some((c) => c.courses.some((course) => course.active));

  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <GraduationCap className="size-5" />
          Select program scope
        </CardTitle>
        <CardDescription>
          Choose a college and course before managing induction data. Settings, students, groups, and reports are scoped
          to the selected course.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {collegesError ? (
          <p className="text-sm text-destructive">Could not load colleges. Refresh and try again.</p>
        ) : null}
        {!hasCourses ? (
          <p className="text-sm text-muted-foreground">
            No active courses yet. Add courses under Colleges before selecting a program scope.
          </p>
        ) : (
          <ProgramScopeSelector />
        )}
      </CardContent>
    </Card>
  );
}
