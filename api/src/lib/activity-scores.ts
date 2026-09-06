import { ActivityType } from '../generated/prisma/client.js';
import { AppError } from './errors.js';
import { formatImportIssue } from './user-facing-error.js';

export function assertMarksInRange(marks: number, maxMarks: number) {
  if (!Number.isInteger(marks) || marks < 0) {
    throw new AppError(
      400,
      'Marks must be a non-negative whole number (0, 1, 2, …). Remove decimals and try again.',
    );
  }
  if (marks > maxMarks) {
    throw new AppError(
      400,
      `Marks cannot exceed the activity maximum of ${maxMarks}. Enter a value from 0 to ${maxMarks}.`,
    );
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
        ? 'Individual scores can only be set on individual or combined activities. Open the matching activity type, or change the activity type in settings.'
        : 'Group scores can only be set on group or combined activities. Open the matching activity type, or change the activity type in settings.',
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
    const others = rowNums.join(', ');
    for (const row of rowNums) {
      errors.push({
        row,
        identifier,
        message: formatImportIssue({
          sheetRow: row,
          column: label === 'student' ? 'Email' : 'Group code',
          value: identifier,
          problem: `appears more than once in this file (also on row${rowNums.length > 2 ? 's' : ''} ${others})`,
          expected: `Each ${label} only once per upload`,
        }),
      });
    }
  }
  return errors;
}
