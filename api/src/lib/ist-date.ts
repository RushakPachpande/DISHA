const IST = 'Asia/Kolkata';

/** Calendar date YYYY-MM-DD in IST. */
export function istYmd(d: Date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** UTC date range [start, end) matching Prisma @db.Date for the IST calendar day. */
export function istDayBounds(d: Date = new Date()) {
  const ymd = istYmd(d);
  const start = new Date(`${ymd}T00:00:00.000Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end, ymd };
}
