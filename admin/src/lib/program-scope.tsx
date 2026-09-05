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
import { GraduationCap } from 'lucide-react';
import { BrandLoading } from '@/components/brand';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { bindProgramScope, api } from '@/lib/api';
import { isCourseScopedAdmin, useAuth } from '@/lib/auth';
import { formatDisplayDate } from '@/lib/format-datetime';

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
          Select a program
        </CardTitle>
        <CardDescription>
          Choose a college and course in the sidebar before managing induction data. Settings,
          students, groups, and reports are scoped to the selected course.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {collegesError ? (
          <p className="text-sm text-destructive">
            Could not load colleges. Refresh and try again.
          </p>
        ) : null}
        {!hasCourses ? (
          <p className="text-sm text-muted-foreground">
            No active courses yet. Add courses under Colleges before selecting a program.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Use the nested Program picker in the sidebar to select one course.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
