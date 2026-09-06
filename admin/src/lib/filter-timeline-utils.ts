import { formatDisplayDate, shiftYmd, todayYmd } from './format-datetime';
import { clampYmd } from './program-window';
import type { TimelinePreset, TimelineValue } from './filter-timeline-types';

export function todayRange(today = todayYmd()): TimelineValue {
  return { preset: 'today', from: today, to: today };
}

export function timelineLabel(value: TimelineValue, displayDates = false) {
  if (!displayDates) {
    if (value.preset === 'today') return 'Today';
    if (value.preset === 'yesterday') return 'Yesterday';
  }
  if (value.from === value.to) return formatDisplayDate(value.from);
  return `${formatDisplayDate(value.from)} – ${formatDisplayDate(value.to)}`;
}

export function rangeForPreset(
  preset: Exclude<TimelinePreset, 'custom'>,
  today = todayYmd(),
  minFrom?: string,
  maxTo?: string,
): TimelineValue {
  let ymd = preset === 'yesterday' ? shiftYmd(today, -1) : today;
  if (minFrom && maxTo && minFrom <= maxTo) ymd = clampYmd(ymd, minFrom, maxTo);
  return { preset, from: ymd, to: ymd };
}
