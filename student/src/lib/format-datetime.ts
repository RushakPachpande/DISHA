const IST = 'Asia/Kolkata';

function asDate(value: string | Date) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return new Date(`${value.trim()}T00:00:00.000Z`);
  }
  return value instanceof Date ? value : new Date(value);
}

/** e.g. 16 Aug 2026 */
export function formatDisplayDate(value: string | Date) {
  const d = asDate(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: IST,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/** e.g. 16 August 2026 (longer day headings) */
export function formatDisplayDateLong(value: string | Date) {
  const d = asDate(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: IST,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

/** e.g. 7:53 PM */
export function formatDisplayTime(value: string | Date) {
  const d = asDate(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: IST,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/** e.g. 16 Aug 2026 - 7:53 PM */
export function formatDisplayDateTime(value: string | Date) {
  const d = asDate(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${formatDisplayDate(d)} - ${formatDisplayTime(d)}`;
}

/** e.g. 7:53 PM – 8:30 PM */
export function formatDisplayTimeRange(start: string | Date, end: string | Date) {
  return `${formatDisplayTime(start)} – ${formatDisplayTime(end)}`;
}

/** e.g. 16 Aug 2026 | 7:53 PM – 8:30 PM */
export function formatDisplayQuizWindow(start: string | Date, end: string | Date) {
  return `${formatDisplayDate(start)} | ${formatDisplayTimeRange(start, end)}`;
}
