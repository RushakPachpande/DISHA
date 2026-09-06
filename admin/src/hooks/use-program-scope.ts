import { createContext, useContext } from 'react';

import type { CollegeOption, ProgramScope } from '@/lib/program-scope-types';

type ProgramScopeState = {
  colleges: CollegeOption[];
  collegesLoading: boolean;
  collegesError: boolean;
  scope: ProgramScope | null;
  scopeReady: boolean;
  scopeTransitioning: boolean;
  scopeLocked: boolean;
  collegeId: string;
  courseId: string;
  scopeLabel: string;
  setCollegeId: (collegeId: string) => void;
  setCourseId: (courseId: string) => void;
  applyScope: (
    override?: { collegeId: string; courseId: string },
    options?: { invalidate?: boolean; showTransition?: boolean },
  ) => Promise<boolean>;
  refreshColleges: () => void;
};

export const ProgramScopeContext = createContext<ProgramScopeState | null>(null);

export function useProgramScope() {
  const ctx = useContext(ProgramScopeContext);
  if (!ctx) throw new Error('useProgramScope must be used within ProgramScopeProvider');
  return ctx;
}
