import { formatDisplayDate, shiftYmd, todayYmd } from './format-datetime';
import { clampRange, type ProgramWindow } from './program-window';
import type { PerformanceRange } from './performance-range-types';

export const MAX_PERFORMANCE_SPAN_DAYS = 92;

export function calendarLast7Range(window?: ProgramWindow): PerformanceRange {
  const today = todayYmd();
  const clamped = clampRange(shiftYmd(today, -6), today, window);
  if (!clamped.hasReportableDays) {
    return { preset: 'last7', from: today, to: today };
  }
  return { preset: 'last7', from: clamped.from, to: clamped.to };
}

export function trendDefaultRange(): PerformanceRange {
  return { preset: 'last7', from: '', to: '' };
}

export function ymdFromPicker(day: Date) {
  const y = day.getFullYear();
  const m = String(day.getMonth() + 1).padStart(2, '0');
  const d = String(day.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function pickerDate(ymd: string) {
  return new Date(`${ymd}T12:00:00`);
}

function daysInclusive(from: string, to: string) {
  const start = new Date(`${from}T00:00:00.000Z`).getTime();
  const end = new Date(`${to}T00:00:00.000Z`).getTime();
  return Math.round((end - start) / 86_400_000) + 1;
}

export function customRangeValid(
  from: string,
  to: string,
  minFrom: string,
  maxTo: string,
  programLocked: boolean,
) {
  if (!from || !to) return false;
  if (from >= to) return false;
  if (to > maxTo) return false;
  if (from < minFrom) return false;
  if (!programLocked && daysInclusive(from, to) > MAX_PERFORMANCE_SPAN_DAYS) return false;
  return true;
}

export function performanceRangeLabel(value: PerformanceRange) {
  if (value.preset === 'last7') return 'Last 7 Days';
  if (!value.from || !value.to) return 'Last 7 Days';
  return `${formatDisplayDate(value.from)} – ${formatDisplayDate(value.to)}`;
}
