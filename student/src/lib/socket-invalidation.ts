import { queryClient } from '@/lib/query-client';
import type { InvalidatePayload } from '@/lib/socket';

const TAG_QUERY_KEYS: Record<string, string[][]> = {
  attendance: [['attendance'], ['attendance-history'], ['dashboard']],
  leaderboards: [['lb'], ['leaderboard'], ['dashboard']],
  quizzes: [['quizzes'], ['quiz'], ['dashboard']],
  attempts: [['attempt'], ['quiz'], ['dashboard']],
  reflections: [['reflections'], ['reflection'], ['dashboard']],
  assessments: [['assessments'], ['assessment'], ['assessments-active'], ['dashboard']],
  dashboard: [['dashboard']],
  activities: [['activities'], ['dashboard']],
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
