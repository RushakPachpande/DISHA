import { istDateOnly, shiftYmd } from './ist-date.js';

export type ProgramDateWindow = { start: string | null; end: string | null };
export type DayMark = 'P' | 'A' | 'NR' | null;
export type HistoryMark = DayMark | 'sunday';

export interface StudentDayHistoryRow {
  ymd: string;
  weekday: string;
  relative: 'Today' | 'Yesterday' | null;
  isSunday: boolean;
  hasSession: boolean;
  mark: HistoryMark;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function dayPct(present: number, total: number) {
  if (total <= 0) return null;
  return Math.round((present / total) * 1000) / 10;
}

/** Calendar days with sessions from induction start through today (capped at induction end). */
export function overallAttendanceRange(
  window: ProgramDateWindow,
  firstSessionYmd: string | null,
  today: string,
) {
  const start = window.start ?? firstSessionYmd ?? today;
  const end = window.end && window.end < today ? window.end : today;
  if (start > end) return { from: end, to: end };
  return { from: start, to: end };
}

/** Present on a day if marked present on any session that IST day. */
export function studentOverallDayStats(
  sessionYmds: string[],
  presentYmds: Set<string>,
  eligibleFrom: string,
) {
  let daysPresent = 0;
  let daysAbsent = 0;
  for (const ymd of sessionYmds) {
    if (presentYmds.has(ymd)) {
      daysPresent += 1;
      continue;
    }
    if (ymd >= eligibleFrom) daysAbsent += 1;
  }
  return {
    daysPresent,
    daysAbsent,
    attendancePct: dayPct(daysPresent, sessionYmds.length),
  };
}

/** Present if any session that day. Days before registration are not absent. */
export function dayAttendanceMark(
  ymd: string,
  registeredYmd: string,
  hasSessions: boolean,
  present: boolean,
): DayMark {
  if (!hasSessions) return null;
  if (ymd < registeredYmd) return 'NR';
  return present ? 'P' : 'A';
}

/** UTC Sunday for a YYYY-MM-DD stored as an IST calendar date. */
export function isSundayYmd(ymd: string) {
  return istDateOnly(ymd).getUTCDay() === 0;
}

/** One row per calendar day from `from` through `to`, newest first. */
export function studentDayHistoryRows(opts: {
  from: string;
  to: string;
  today: string;
  registeredYmd: string;
  sessionYmds: Set<string>;
  presentYmds: Set<string>;
}): StudentDayHistoryRow[] {
  const yesterday = shiftYmd(opts.today, -1);
  const rows: StudentDayHistoryRow[] = [];
  let ymd = opts.to;
  while (ymd >= opts.from) {
    const isSunday = isSundayYmd(ymd);
    const hasSession = opts.sessionYmds.has(ymd);
    const mark: HistoryMark =
      isSunday && !hasSession
        ? 'sunday'
        : dayAttendanceMark(ymd, opts.registeredYmd, hasSession, opts.presentYmds.has(ymd));
    const weekday = WEEKDAYS[istDateOnly(ymd).getUTCDay()] ?? '';
    rows.push({
      ymd,
      weekday,
      relative: ymd === opts.today ? 'Today' : ymd === yesterday ? 'Yesterday' : null,
      isSunday,
      hasSession,
      mark,
    });
    if (ymd === opts.from) break;
    ymd = shiftYmd(ymd, -1);
  }
  return rows;
}
