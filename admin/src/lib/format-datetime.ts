const IST = 'Asia/Kolkata';

function asDate(value: string | Date) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return new Date(`${value.trim()}T00:00:00.000Z`);
  }
  return value instanceof Date ? value : new Date(value);
}

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

/** Calendar date YYYY-MM-DD in Asia/Kolkata. */
export function formatDateYmd(value: string | Date) {
  const d = asDate(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** Plain YYYY-MM-DD kept as-is; ISO instants use the Asia/Kolkata calendar day. */
export function calendarYmd(value: string | Date) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  }
  return formatDateYmd(value);
}

export function todayYmd() {
  return formatDateYmd(new Date());
}

export function shiftYmd(ymd: string, days: number) {
  const start = new Date(`${ymd}T00:00:00.000Z`);
  start.setUTCDate(start.getUTCDate() + days);
  return `${start.getUTCFullYear()}-${pad2(start.getUTCMonth() + 1)}-${pad2(start.getUTCDate())}`;
}

/** ISO instant for a campus wall-clock time. Independent of browser TZ. */
export function combineIstIso(dateYmd: string, hm: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd) || !/^\d{2}:\d{2}$/.test(hm)) return null;
  const d = new Date(`${dateYmd}T${hm}:00+05:30`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

/** 24h HH:mm in Asia/Kolkata — form values, not display copy. */
export function formatTimeHm(value: string | Date) {
  const d = asDate(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  return `${pad2(Number(hour))}:${pad2(Number(minute))}`;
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

/** e.g. 16 Aug 2026 - 7:53 PM – 8:30 PM */
export function formatDisplayDateTimeRange(start: string | Date, end: string | Date) {
  return `${formatDisplayDate(start)} - ${formatDisplayTimeRange(start, end)}`;
}
