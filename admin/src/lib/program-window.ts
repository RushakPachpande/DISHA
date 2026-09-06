import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { shiftYmd, todayYmd } from '@/lib/format-datetime';
import { getProgramFilterSnapshot, programFilterQueryKey } from '@/lib/program-filter-utils';

const MAX_SPAN_DAYS = 92;

export type ProgramWindow = { start: string | null; end: string | null };

export type DateBounds = {
  minFrom: string;
  maxTo: string;
  programLocked: boolean;
  /** False when induction start is still in the future (no valid report day yet). */
  hasReportableDays: boolean;
};

export function useProgramWindow() {
  const filter = getProgramFilterSnapshot();
  const filterKey = programFilterQueryKey(filter);
  return useQuery({
    queryKey: ['program-window', filterKey],
    queryFn: () => api<ProgramWindow>('/api/reports/program-window'),
    staleTime: 60_000,
    enabled: Boolean(filter?.courseIds.length),
  });
}

export function filterDateBounds(
  window: ProgramWindow | undefined,
  today = todayYmd(),
): DateBounds {
  if (window?.start && window?.end) {
    const maxTo = window.end < today ? window.end : today;
    const minFrom = window.start;
    return {
      minFrom,
      maxTo,
      programLocked: true,
      hasReportableDays: minFrom <= maxTo,
    };
  }
  return {
    minFrom: shiftYmd(today, -MAX_SPAN_DAYS),
    maxTo: today,
    programLocked: false,
    hasReportableDays: true,
  };
}

export function clampYmd(ymd: string, minFrom: string, maxTo: string) {
  if (minFrom > maxTo) return ymd;
  if (ymd < minFrom) return minFrom;
  if (ymd > maxTo) return maxTo;
  return ymd;
}

export function clampRange(
  from: string,
  to: string,
  window: ProgramWindow | undefined,
  today = todayYmd(),
) {
  const bounds = filterDateBounds(window, today);
  // Program has not started yet — do not invent future dates the API will reject.
  if (!bounds.hasReportableDays) {
    return { from: today, to: today, ...bounds };
  }
  let nextFrom = clampYmd(from, bounds.minFrom, bounds.maxTo);
  let nextTo = clampYmd(to, bounds.minFrom, bounds.maxTo);
  if (nextFrom > nextTo) {
    nextFrom = bounds.minFrom;
    nextTo = bounds.maxTo;
  }
  return { from: nextFrom, to: nextTo, ...bounds };
}
