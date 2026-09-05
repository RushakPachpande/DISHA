import { istInstantBounds, ymdDayBounds } from './ist-date.js';

export const ALL_QUIZZES_ID = 'all';

export type OverallAsOf = {
  eventEnd: Date;
  eventStart?: Date;
  studentCreatedBefore: Date;
  courseId?: string;
  groupId?: string;
};

export function isAllQuizzesQuery(raw: unknown): boolean {
  return raw === ALL_QUIZZES_ID;
}

export function scorePercentage(score: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((score / total) * 100);
}

export function overallAsOfEndOfDay(ymd: string, courseId?: string, groupId?: string): OverallAsOf {
  return {
    eventEnd: ymdDayBounds(ymd).end,
    studentCreatedBefore: istInstantBounds(ymd).end,
    ...(courseId ? { courseId } : {}),
    ...(groupId ? { groupId } : {}),
  };
}

export function groupMemberBoardPoints(groupQuizPoints: number, activityPoints: number) {
  return groupQuizPoints + activityPoints;
}

export function assignRanks<T extends { score: number }>(rows: T[]): (T & { rank: number })[] {
  return rows.map((row, index) => ({ ...row, rank: index + 1 }));
}

function compareTieBreakAt(a: number | null, b: number | null) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

export function compareGroupsByPercentage<
  T extends {
    attempted: boolean;
    percentage: number | null;
    tieBreakAt: number | null;
    groupName: string;
    groupId: string;
  },
>(a: T, b: T) {
  if (a.attempted !== b.attempted) return a.attempted ? -1 : 1;
  const aPct = a.percentage ?? -1;
  const bPct = b.percentage ?? -1;
  if (bPct !== aPct) return bPct - aPct;
  const bySubmissionTime = compareTieBreakAt(a.tieBreakAt, b.tieBreakAt);
  if (bySubmissionTime !== 0) return bySubmissionTime;
  const byName = a.groupName.localeCompare(b.groupName);
  if (byName !== 0) return byName;
  return a.groupId.localeCompare(b.groupId);
}

export function rankGroupsByPercentage<
  T extends {
    attempted: boolean;
    percentage: number | null;
    tieBreakAt: number | null;
    groupName: string;
    groupId: string;
    score: number;
  },
>(rows: T[]) {
  return assignRanks([...rows].sort(compareGroupsByPercentage));
}

export function compareIndividualsByPercentage<
  T extends {
    attempted: boolean;
    percentage: number | null;
    tieBreakAt: number | null;
    fullName: string;
    studentId: string;
  },
>(a: T, b: T) {
  if (a.attempted !== b.attempted) return a.attempted ? -1 : 1;
  const aPct = a.percentage ?? -1;
  const bPct = b.percentage ?? -1;
  if (bPct !== aPct) return bPct - aPct;
  const bySubmissionTime = compareTieBreakAt(a.tieBreakAt, b.tieBreakAt);
  if (bySubmissionTime !== 0) return bySubmissionTime;
  const byName = a.fullName.localeCompare(b.fullName);
  if (byName !== 0) return byName;
  return a.studentId.localeCompare(b.studentId);
}

export function rankIndividualsByPercentage<
  T extends {
    attempted: boolean;
    percentage: number | null;
    tieBreakAt: number | null;
    fullName: string;
    studentId: string;
    score: number;
  },
>(rows: T[]) {
  return assignRanks([...rows].sort(compareIndividualsByPercentage));
}
