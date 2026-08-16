const IST = 'Asia/Kolkata';

/** Calendar date YYYY-MM-DD in IST (filenames, comparisons). */
export function istYmd(d: Date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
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

/** UTC date range [start, end) matching Prisma @db.Date for the IST calendar day. */
export function istDayBounds(d: Date = new Date()) {
  const ymd = istYmd(d);
  const start = new Date(`${ymd}T00:00:00.000Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end, ymd };
}
