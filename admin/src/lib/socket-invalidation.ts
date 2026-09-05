import { queryClient } from '@/lib/query-client';
import type { InvalidatePayload } from '@/lib/socket';

const TAG_QUERY_KEYS: Record<string, string[][]> = {
  attendance: [
    ['att'],
    ['att-status'],
    ['att-admin'],
    ['attendance'],
    ['attendance-admin'],
    ['live-att'],
  ],
  leaderboards: [['lb'], ['leaderboards'], ['leaderboard']],
  quizzes: [['quizzes'], ['quiz']],
  attempts: [['attempts'], ['quiz']],
  reflections: [['reflections'], ['reflection']],
  assessments: [['assessments'], ['assessment']],
  dashboard: [['admin-dash'], ['dashboard'], ['daywise'], ['group-heatmap']],
  activities: [['activities'], ['activity']],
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
