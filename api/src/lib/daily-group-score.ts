export type ScoreWeights = {
  quiz: number;
  attendance: number;
  activity: number;
  reflection: number;
};

export type ScoreStatus = 'good' | 'caution' | 'lagging' | 'pending';
export type ScoreScenario =
  'quiz_att_ref' | 'quiz_att_act_ref' | 'att_act_ref' | 'att_ref' | 'incomplete';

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

export type ReflectionDayBundle = {
  maxPoints: number;
  byStudent: Map<string, { completed: boolean; points: number | null }>;
};

export function buildReflectionBundles(
  reflections: {
    maxPoints: number;
    submissions: { studentId: string; points: number | null; completedAt: Date | null }[];
  }[],
): ReflectionDayBundle[] {
  return reflections.map((reflection) => {
    const byStudent = new Map<string, { completed: boolean; points: number | null }>();
    for (const submission of reflection.submissions) {
      byStudent.set(submission.studentId, {
        completed: submission.completedAt != null,
        points: submission.points,
      });
    }
    return { maxPoints: reflection.maxPoints, byStudent };
  });
}

export function studentReflectionScore(studentId: string, bundles: ReflectionDayBundle[]) {
  if (bundles.length === 0) {
    return {
      score: null as number | null,
      pending: false,
      marks: null as number | null,
      max: null as number | null,
    };
  }
  let pending = false;
  let marks = 0;
  let max = 0;
  const pcts: number[] = [];
  for (const bundle of bundles) {
    const entry = bundle.byStudent.get(studentId);
    if (!entry?.completed) {
      pcts.push(0);
      max += bundle.maxPoints;
      continue;
    }
    if (entry.points == null) {
      pending = true;
      break;
    }
    pcts.push((entry.points / bundle.maxPoints) * 100);
    marks += entry.points;
    max += bundle.maxPoints;
  }
  if (pending) return { score: null, pending: true, marks: null, max: null };
  return { score: round1(mean(pcts)), pending: false, marks, max };
}

export function groupReflectionScore(memberIds: string[], bundles: ReflectionDayBundle[]) {
  if (bundles.length === 0 || memberIds.length === 0) {
    return { score: null as number | null, pending: false };
  }
  const results = memberIds.map((id) => studentReflectionScore(id, bundles));
  if (results.some((result) => result.pending)) return { score: null, pending: true };
  return { score: round1(mean(results.map((result) => result.score ?? 0))), pending: false };
}

export function reflectionSubmissionPct(memberIds: string[], bundles: ReflectionDayBundle[]) {
  if (memberIds.length === 0 || bundles.length === 0) return null;
  let slots = 0;
  let submitted = 0;
  for (const memberId of memberIds) {
    for (const bundle of bundles) {
      slots += 1;
      if (bundle.byStudent.get(memberId)?.completed) submitted += 1;
    }
  }
  return slots === 0 ? 0 : (submitted / slots) * 100;
}

export function resolveGroupReflectionPct(memberIds: string[], bundles: ReflectionDayBundle[]) {
  if (bundles.length === 0 || memberIds.length === 0) {
    return { score: null as number | null, pointsPending: false };
  }
  const pointsResult = groupReflectionScore(memberIds, bundles);
  if (!pointsResult.pending && pointsResult.score != null) {
    return { score: pointsResult.score, pointsPending: false };
  }
  const fallback = reflectionSubmissionPct(memberIds, bundles);
  return { score: fallback == null ? null : round1(fallback), pointsPending: true };
}

export function resolveStudentReflectionScore(studentId: string, bundles: ReflectionDayBundle[]) {
  if (bundles.length === 0) {
    return {
      score: null as number | null,
      pointsPending: false,
      marks: null as number | null,
      max: null as number | null,
    };
  }
  const pointsResult = studentReflectionScore(studentId, bundles);
  if (!pointsResult.pending && pointsResult.score != null) {
    return { ...pointsResult, pointsPending: false };
  }
  let slots = 0;
  let submitted = 0;
  let max = 0;
  for (const bundle of bundles) {
    slots += 1;
    max += bundle.maxPoints;
    if (bundle.byStudent.get(studentId)?.completed) submitted += 1;
  }
  const score = slots === 0 ? 0 : round1((submitted / slots) * 100);
  return { score, pointsPending: true, marks: null, max: max || null };
}

export function reflectionPendingForGroup(memberIds: string[], bundles: ReflectionDayBundle[]) {
  return resolveGroupReflectionPct(memberIds, bundles).pointsPending;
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
