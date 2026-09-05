const IST = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^\d{2}:\d{2}$/;

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

/** Instant for YYYY-MM-DD + HH:mm as Asia/Kolkata wall clock. Independent of process TZ. */
export function combineIstDateTime(dateYmd: string, hm: string): Date {
  return new Date(`${dateYmd}T${hm}:00${IST_OFFSET}`);
}

/** Prisma @db.Date value for a calendar day (UTC midnight of YYYY-MM-DD). */
export function istDateOnly(dateYmd: string): Date {
  return new Date(`${dateYmd}T00:00:00.000Z`);
}

/** Calendar date YYYY-MM-DD in IST (filenames, comparisons). */
export function istYmd(d: Date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/**
 * Calendar YYYY-MM-DD. Plain date strings are kept as-is.
 * ISO instants use the Asia/Kolkata calendar day — never the UTC prefix.
 */
export function calendarYmd(value: string | Date): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (YMD.test(trimmed)) return trimmed;
    const d = new Date(trimmed);
    if (Number.isNaN(d.getTime())) return '';
    return istYmd(d);
  }
  return istYmd(value);
}

export function parseInstant(value: string | Date | undefined | null): Date {
  if (value instanceof Date) return value;
  if (value == null || value === '') return new Date(Number.NaN);
  return new Date(value);
}

/** 24h HH:mm in Asia/Kolkata. */
export function istHm(value: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  return `${pad2(Number(hour))}:${pad2(Number(minute))}`;
}

/** Prefer explicit IST HH:mm; otherwise parse ISO instants. */
export function istWindowFromInput(input: {
  scheduledDate: string | Date;
  startTime?: string;
  endTime?: string;
  startsAt?: string | Date;
  endsAt?: string | Date;
}) {
  const ymd = calendarYmd(input.scheduledDate);
  const startsAt =
    input.startTime && HM.test(input.startTime)
      ? combineIstDateTime(ymd, input.startTime)
      : parseInstant(input.startsAt);
  const endsAt =
    input.endTime && HM.test(input.endTime)
      ? combineIstDateTime(ymd, input.endTime)
      : parseInstant(input.endsAt);
  return { ymd, date: istDateOnly(ymd), startsAt, endsAt };
}

export function serializeIstWindow(row: { scheduledDate: Date; startsAt: Date; endsAt: Date }) {
  return {
    scheduledDate: istYmd(row.scheduledDate),
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    startTime: istHm(row.startsAt),
    endTime: istHm(row.endsAt),
  };
}

export function withIstWindow<T extends { scheduledDate: Date; startsAt: Date; endsAt: Date }>(
  row: T,
) {
  return { ...row, ...serializeIstWindow(row) };
}

/** Human-readable date in IST, e.g. 16 Aug 2026. */
export function istDisplayDate(d: Date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: IST,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/** Human-readable time in IST, e.g. 7:53 PM. */
export function istDisplayTime(d: Date) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: IST,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/** Human-readable date+time in IST, e.g. 16 Aug 2026 - 7:53 PM. */
export function istDisplayDateTime(d: Date) {
  return `${istDisplayDate(d)} - ${istDisplayTime(d)}`;
}

/** @deprecated Prefer istDisplayDateTime for exports/UI. Kept as alias. */
export function istDateTime(d: Date) {
  return istDisplayDateTime(d);
}

export function shiftYmd(ymd: string, days: number) {
  const start = istDateOnly(ymd);
  start.setUTCDate(start.getUTCDate() + days);
  return `${start.getUTCFullYear()}-${pad2(start.getUTCMonth() + 1)}-${pad2(start.getUTCDate())}`;
}

/** UTC date range [start, end) matching Prisma @db.Date for an IST calendar YYYY-MM-DD. */
export function ymdDayBounds(ymd: string) {
  const start = istDateOnly(ymd);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end, ymd };
}

/** Instant range [start, end) for timestamps that fall on an IST calendar day. */
export function istInstantBounds(ymd: string) {
  return {
    start: combineIstDateTime(ymd, '00:00'),
    end: combineIstDateTime(shiftYmd(ymd, 1), '00:00'),
    ymd,
  };
}

/** UTC date range [start, end) matching Prisma @db.Date for the IST calendar day. */
export function istDayBounds(d: Date = new Date()) {
  return ymdDayBounds(istYmd(d));
}
