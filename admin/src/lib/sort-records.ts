export type SortDir = 'asc' | 'desc';

function rankValue(value: unknown): number | string | boolean | null {
  if (value == null || value === '') return null;
  if (typeof value === 'boolean' || typeof value === 'number') return value;
  const text = String(value).trim();
  if (text === '—' || text === '-') return null;
  const n = Number(text);
  if (Number.isFinite(n) && text !== '') return n;
  return text.toLowerCase();
}

export function compareValues(a: unknown, b: unknown): number {
  const av = rankValue(a);
  const bv = rankValue(b);
  if (av == null && bv == null) return 0;
  if (av == null) return 1;
  if (bv == null) return -1;
  if (typeof av === 'boolean' && typeof bv === 'boolean') return Number(av) - Number(bv);
  if (typeof av === 'number' && typeof bv === 'number') return av - bv;
  return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' });
}

export function sortRecords<T>(
  rows: T[],
  sortBy: string,
  sortDir: SortDir,
  accessors: Record<string, (row: T) => unknown>,
): T[] {
  const get = accessors[sortBy];
  if (!get) return rows;
  const dir = sortDir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => compareValues(get(a), get(b)) * dir);
}
