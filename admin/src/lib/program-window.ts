import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { shiftYmd, todayYmd } from '@/lib/format-datetime';
import { getProgramScopeSnapshot } from '@/lib/program-scope';

const MAX_SPAN_DAYS = 92;

export type ProgramWindow = { start: string | null; end: string | null };

export function useProgramWindow() {
  const scope = getProgramScopeSnapshot();
  return useQuery({
    queryKey: ['program-window', scope?.collegeId, scope?.courseId],
    queryFn: () => api<ProgramWindow>('/api/reports/program-window'),
    staleTime: 60_000,
    enabled: Boolean(scope?.collegeId && scope?.courseId),
  });
}

export function filterDateBounds(window: ProgramWindow | undefined, today = todayYmd()) {
  if (window?.start && window?.end) {
    const maxTo = window.end < today ? window.end : today;
    return { minFrom: window.start, maxTo, programLocked: true as const };
  }
  return { minFrom: shiftYmd(today, -MAX_SPAN_DAYS), maxTo: today, programLocked: false as const };
}

export function clampYmd(ymd: string, minFrom: string, maxTo: string) {
  if (ymd < minFrom) return minFrom;
  if (ymd > maxTo) return maxTo;
  return ymd;
}

export function clampRange(from: string, to: string, window: ProgramWindow | undefined, today = todayYmd()) {
  const bounds = filterDateBounds(window, today);
  let nextFrom = clampYmd(from, bounds.minFrom, bounds.maxTo);
  let nextTo = clampYmd(to, bounds.minFrom, bounds.maxTo);
  if (nextFrom > nextTo) {
    nextFrom = bounds.minFrom;
    nextTo = bounds.maxTo;
  }
  return { from: nextFrom, to: nextTo, ...bounds };
}
