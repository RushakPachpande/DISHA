export type LeaderboardDisplayKind = 'individual' | 'group';
export type LeaderboardDisplayPeriod = 'daily' | 'overall';

export interface LeaderboardDisplayParams {
  kind: LeaderboardDisplayKind;
  period: LeaderboardDisplayPeriod;
  quizId?: string;
}

export const LEADERBOARD_DISPLAY_WINDOW_NAME = 'disha-leaderboard-display';

export function leaderboardDisplayPath(params: LeaderboardDisplayParams) {
  const qs = new URLSearchParams();
  qs.set('kind', params.kind);
  qs.set('period', params.period);
  if (params.quizId) qs.set('quizId', params.quizId);
  return `/admin/leaderboards/display?${qs.toString()}`;
}

let displayWindow: Window | null = null;

export function openLeaderboardDisplayWindow(params: LeaderboardDisplayParams): Window | null {
  const path = leaderboardDisplayPath(params);
  if (displayWindow && !displayWindow.closed) {
    displayWindow.location.href = path;
    displayWindow.focus();
    return displayWindow;
  }
  const next = window.open(
    path,
    LEADERBOARD_DISPLAY_WINDOW_NAME,
    'popup=yes,width=1600,height=900,menubar=no,toolbar=no,location=no,status=no',
  );
  if (!next || next.closed) return null;
  displayWindow = next;
  next.focus();
  return next;
}
