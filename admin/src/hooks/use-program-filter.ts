import { createContext, useContext } from 'react';

import type { ProgramFilterState } from '@/lib/program-filter-types';

export const ProgramFilterContext = createContext<ProgramFilterState | null>(null);

export function useProgramFilter() {
  const ctx = useContext(ProgramFilterContext);
  if (!ctx) throw new Error('useProgramFilter must be used within ProgramFilterProvider');
  return ctx;
}
