import { ActivityType } from '../generated/prisma/client.js';
import { AppError } from './errors.js';

export function assertMarksInRange(marks: number, maxMarks: number) {
  if (!Number.isInteger(marks) || marks < 0) {
    throw new AppError(400, 'Marks must be a non-negative integer');
  }
  if (marks > maxMarks) {
    throw new AppError(400, `Marks cannot exceed maximum (${maxMarks})`);
  }
}

export function assertScoreTypeMatch(activityType: ActivityType, expected: 'individual' | 'group') {
  const ok =
    expected === 'individual'
      ? activityType === 'individual' || activityType === 'both'
      : activityType === 'group' || activityType === 'both';
  if (!ok) {
    throw new AppError(
      400,
      expected === 'individual'
        ? 'Individual scores can only be set on individual or combined activities'
        : 'Group scores can only be set on group or combined activities',
    );
  }
}

export function normalizeGroupCode(code: string) {
  return code.trim().toUpperCase();
}

export function parseMarksValue(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const text = String(raw).trim();
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : NaN;
}

export interface ImportValidRow {
  entityId: string;
  identifier: string;
  displayName: string;
  marks: number;
  remarks: string | null;
}

export interface ImportErrorRow {
  row: number;
  identifier: string;
  message: string;
}

export function detectDuplicateIdentifiers(
  rows: { row: number; identifier: string }[],
  label: string,
): ImportErrorRow[] {
  const counts = new Map<string, number[]>();
  for (const r of rows) {
    if (!r.identifier) continue;
    const list = counts.get(r.identifier) ?? [];
    list.push(r.row);
    counts.set(r.identifier, list);
  }
  const errors: ImportErrorRow[] = [];
  for (const [identifier, rowNums] of counts) {
    if (rowNums.length < 2) continue;
    for (const row of rowNums) {
      errors.push({
        row,
        identifier,
        message: `Duplicate ${label} in uploaded file`,
      });
    }
  }
  return errors;
}
