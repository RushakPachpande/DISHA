export type ScoreWeights = {
  quiz: number;
  attendance: number;
  activity: number;
  reflection: number;
};

export type ScoreStatus = 'good' | 'caution' | 'lagging' | 'pending';
export type ScoreScenario =
  | 'quiz_att_ref'
  | 'quiz_att_act_ref'
  | 'att_act_ref'
  | 'att_ref'
  | 'incomplete';

export type ScoreComponents = {
  quiz: number | null;
  attendance: number | null;
  activity: number | null;
  reflection: number | null;
};

export function round1(value: number) {
  return Math.round(value * 10) / 10;
}

export function mean(values: number[]) {
  if (values.length === 0) return 0;
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

export function approvedWeights(hasQuiz: boolean, hasActivity: boolean): ScoreWeights {
  if (hasQuiz && hasActivity) {
    return { quiz: 40, attendance: 20, activity: 20, reflection: 20 };
  }
  if (hasQuiz) {
    return { quiz: 40, attendance: 30, activity: 0, reflection: 30 };
  }
  if (hasActivity) {
    return { quiz: 0, attendance: 40, activity: 30, reflection: 30 };
  }
  return { quiz: 0, attendance: 50, activity: 0, reflection: 50 };
}

export function scenarioIsComplete(hasAttendance: boolean, hasReflection: boolean) {
  return hasAttendance && hasReflection;
}

export function calculationScenario(
  hasQuiz: boolean,
  hasActivity: boolean,
  complete: boolean,
): ScoreScenario {
  if (!complete) return 'incomplete';
  if (hasQuiz && hasActivity) return 'quiz_att_act_ref';
  if (hasQuiz) return 'quiz_att_ref';
  if (hasActivity) return 'att_act_ref';
  return 'att_ref';
}

export function scoreStatus(dailyScore: number | null): ScoreStatus {
  if (dailyScore == null) return 'pending';
  if (dailyScore >= 70) return 'good';
  if (dailyScore >= 50) return 'caution';
  return 'lagging';
}

export function weightedTotal(
  components: ScoreComponents,
  weights: ScoreWeights,
  complete: boolean,
) {
  if (!complete) return null;
  const total =
    ((components.quiz ?? 0) * weights.quiz +
      (components.attendance ?? 0) * weights.attendance +
      (components.activity ?? 0) * weights.activity +
      (components.reflection ?? 0) * weights.reflection) /
    100;
  return round1(total);
}

export function quizPctIncludingZeros(
  memberIds: string[],
  quizIds: string[],
  attemptPct: Map<string, number>,
) {
  if (quizIds.length === 0 || memberIds.length === 0) return null;
  const studentPcts = memberIds.map((memberId) => {
    const pcts = quizIds.map((quizId) => attemptPct.get(`${quizId}:${memberId}`) ?? 0);
    return mean(pcts);
  });
  return mean(studentPcts);
}

export function attendancePct(memberIds: string[], presentIds: Set<string>) {
  if (memberIds.length === 0) return null;
  const present = memberIds.filter((id) => presentIds.has(id)).length;
  return (present / memberIds.length) * 100;
}

export function reflectionPct(memberIds: string[], submittedIds: Set<string>) {
  if (memberIds.length === 0) return null;
  const submitted = memberIds.filter((id) => submittedIds.has(id)).length;
  return (submitted / memberIds.length) * 100;
}

export function sliceReportableDays(daysNewestFirst: string[], page: number, pageSize = 3) {
  const total = daysNewestFirst.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize) || 1);
  const safePage = Math.min(Math.max(1, page), pageCount);
  const start = (safePage - 1) * pageSize;
  return {
    page: safePage,
    pageCount,
    total,
    ymds: daysNewestFirst.slice(start, start + pageSize),
  };
}

export function assignRanks<T extends { dailyScore: number | null; name: string }>(rows: T[]) {
  const scored = rows
    .filter((row) => row.dailyScore != null)
    .sort((a, b) => (b.dailyScore ?? 0) - (a.dailyScore ?? 0) || a.name.localeCompare(b.name));
  const pending = rows
    .filter((row) => row.dailyScore == null)
    .sort((a, b) => a.name.localeCompare(b.name));
  return [
    ...scored.map((row, index) => ({ ...row, rank: index + 1 })),
    ...pending.map((row) => ({ ...row, rank: null as number | null })),
  ];
}

export function ymdFromDate(value: Date) {
  return value.toISOString().slice(0, 10);
}
