export const HIGHLIGHT_LIMIT = 5;

export interface HighlightableRow {
  attempted?: boolean;
  rank: number;
}

export interface HighlightRow {
  id: string;
  name: string;
  groupName: string | null;
  groupId?: string | null;
  rank: number;
  score: number;
  total?: number;
  percentage?: number | null;
}

export function pickHighlights<T extends HighlightableRow>(
  rows: T[],
  toRow: (row: T) => HighlightRow,
  limit = HIGHLIGHT_LIMIT,
): { top: HighlightRow[]; bottom: HighlightRow[] } {
  const attempters = rows
    .filter((row) => row.attempted)
    .slice()
    .sort((a, b) => a.rank - b.rank);
  const topSource = attempters.slice(0, limit);
  const remaining = attempters.slice(topSource.length);
  return {
    top: topSource.map(toRow),
    bottom: remaining.slice(-limit).map(toRow),
  };
}

export function individualHighlight(row: {
  studentId: string;
  fullName: string;
  groupId: string | null;
  groupName: string | null;
  rank: number;
  score: number;
  total?: number;
  percentage?: number | null;
}): HighlightRow {
  return {
    id: row.studentId,
    name: row.fullName,
    groupName: row.groupName,
    groupId: row.groupId,
    rank: row.rank,
    score: row.score,
    total: row.total,
    percentage: row.percentage,
  };
}

export function groupHighlight(row: {
  groupId: string;
  groupName: string;
  rank: number;
  score: number;
  total?: number;
  percentage?: number | null;
}): HighlightRow {
  return {
    id: row.groupId,
    name: row.groupName,
    groupName: null,
    rank: row.rank,
    score: row.score,
    total: row.total,
    percentage: row.percentage,
  };
}
