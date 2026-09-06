import { queryClient } from '@/lib/query-client';
import type { InvalidatePayload } from '@/lib/socket';

const TAG_QUERY_KEYS: Record<string, string[][]> = {
  attendance: [
    ['attendance'],
    ['attendance-history'],
    ['attendance-context'],
    ['dashboard'],
    ['mentor-attendance'],
    ['mentor-home'],
  ],
  leaderboards: [['lb'], ['leaderboard'], ['dashboard'], ['mentor-home']],
  quizzes: [
    ['quizzes'],
    ['quizzes-active'],
    ['quiz'],
    ['dashboard'],
    ['mentor-quizzes'],
    ['mentor-home'],
  ],
  attempts: [['attempt'], ['quiz'], ['assessment-attempt'], ['dashboard']],
  reflections: [
    ['reflections'],
    ['reflections-active'],
    ['reflection'],
    ['dashboard'],
    ['mentor-reflections'],
    ['mentor-home'],
  ],
  assessments: [
    ['assessments'],
    ['assessments-active'],
    ['assessment'],
    ['assessment-attempt'],
    ['dashboard'],
    ['mentor-assessments'],
    ['mentor-home'],
  ],
  dashboard: [['dashboard'], ['mentor-home']],
  activities: [['activities'], ['dashboard'], ['mentor-activities'], ['mentor-home']],
  settings: [['dashboard'], ['mentor-home'], ['settings']],
  groups: [['dashboard'], ['mentor-home'], ['group']],
  students: [['dashboard'], ['mentor-home']],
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
