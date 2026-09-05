import { queryClient } from '@/lib/query-client';
import type { InvalidatePayload } from '@/lib/socket';

const TAG_QUERY_KEYS: Record<string, string[][]> = {
  attendance: [
    ['att'],
    ['att-status'],
    ['att-status-roster'],
    ['att-admin'],
    ['attendance'],
    ['attendance-admin'],
    ['live-att'],
    ['reports-attendance'],
  ],
  leaderboards: [
    ['lb'],
    ['leaderboards'],
    ['leaderboard'],
    ['admin-lb'],
    ['admin-lb-display'],
  ],
  quizzes: [['quizzes'], ['quiz'], ['quiz-responses'], ['reattempt-grants']],
  attempts: [['attempts'], ['quiz'], ['quiz-responses'], ['reattempt-grants']],
  reflections: [['reflections'], ['reflection'], ['reflection-responses']],
  assessments: [['assessments'], ['assessment'], ['assessment-results']],
  dashboard: [
    ['admin-dash'],
    ['dashboard'],
    ['dashboard-daywise-trend'],
    ['dashboard-group-performance'],
    ['daywise'],
    ['group-heatmap'],
    ['group-matrix'],
    ['group-matrix-detail'],
    ['reports-groups'],
    ['reports-student'],
    ['reports-attendance'],
  ],
  activities: [['activities'], ['activity'], ['activity-scores']],
  settings: [['settings'], ['campus-locations'], ['program-window'], ['admin-dash'], ['dashboard']],
  groups: [
    ['groups'],
    ['groups-all'],
    ['dashboard-groups'],
    ['dashboard-trend-groups'],
    ['dashboard-group-performance'],
    ['reports-groups'],
  ],
  students: [['students'], ['students-admin'], ['reports-student']],
  notifications: [['notifications']],
};

export function applySocketInvalidation(payload: InvalidatePayload) {
  const tags = payload.tags ?? [];
  for (const tag of tags) {
    const keys = TAG_QUERY_KEYS[tag] ?? [[tag]];
    for (const queryKey of keys) {
      void queryClient.invalidateQueries({ queryKey });
    }
  }
}
