export type ProgramDateWindow = { start: string | null; end: string | null };
export type DayMark = 'P' | 'A' | 'NR' | null;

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
