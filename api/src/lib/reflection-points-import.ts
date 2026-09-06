import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { normalizeEmail } from './normalize.js';
import { realActiveStudentWhere } from './real-student.js';
import { formatImportIssue, noWorksheetMessage } from './user-facing-error.js';

export type ParsedPointsRow = {
  row: number;
  email: string;
  reflectionTitle: string;
  pointsRaw: unknown;
};

export type PointsImportValidRow = {
  submissionId: string;
  email: string;
  displayName: string;
  points: number;
};

export type PointsImportErrorRow = {
  row: number;
  email: string;
  message: string;
};

function headerKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return '';
  if (typeof value === 'object' && value !== null && 'text' in value) {
    return String((value as { text: string }).text ?? '').trim();
  }
  if (value instanceof Date) return value.toISOString();
  return String(value).trim();
}

function parsePointsValue(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const text = String(raw).trim();
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function detectDuplicateEmails(rows: { row: number; email: string }[]): PointsImportErrorRow[] {
  const seen = new Map<string, number>();
  const errors: PointsImportErrorRow[] = [];
  for (const row of rows) {
    if (!row.email) continue;
    const prev = seen.get(row.email);
    if (prev != null) {
      errors.push({
        row: row.row,
        email: row.email,
        message: formatImportIssue({
          sheetRow: row.row,
          column: 'Email',
          value: row.email,
          problem: `appears more than once in this file (also on row ${prev})`,
          expected: 'Each student email only once per upload',
        }),
      });
    } else {
      seen.set(row.email, row.row);
    }
  }
  return errors;
}

export async function parseReflectionPointsFile(
  file: Express.Multer.File,
): Promise<ParsedPointsRow[]> {
  const workbook = new ExcelJS.Workbook();
  const name = file.originalname.toLowerCase();
  const buffer = Buffer.from(file.buffer);
  if (name.endsWith('.csv') || file.mimetype === 'text/csv') {
    await workbook.csv.read(Readable.from(buffer));
  } else {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new AppError(400, noWorksheetMessage());

  const headers: string[] = [];
  sheet.getRow(1).eachCell((cell, col) => {
    headers[col] = headerKey(cellText(cell.value));
  });

  const emailKeys = new Set(['email', 'studentemail', 'registrationemail']);
  const titleKeys = new Set(['reflection', 'reflectiontitle', 'title']);
  const pointsKeys = new Set(['points', 'point', 'marks', 'mark', 'score']);

  const rows: ParsedPointsRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    let email = '';
    let reflectionTitle = '';
    let pointsRaw: unknown = '';
    let any = false;
    row.eachCell((cell, col) => {
      const key = headers[col] ?? '';
      const text = cellText(cell.value);
      if (!text && cell.value == null) return;
      any = true;
      if (emailKeys.has(key)) email = text;
      else if (titleKeys.has(key)) reflectionTitle = text;
      else if (pointsKeys.has(key)) pointsRaw = text || cell.value;
    });
    if (!any) return;
    rows.push({
      row: rowNumber,
      email: normalizeEmail(email),
      reflectionTitle: reflectionTitle.trim(),
      pointsRaw,
    });
  });
  return rows;
}

export async function validateReflectionPointsRows(
  reflectionId: string,
  parsed: ParsedPointsRow[],
): Promise<{
  valid: PointsImportValidRow[];
  errors: PointsImportErrorRow[];
  reflection: { id: string; title: string; maxPoints: number };
}> {
  const reflection = await prisma.reflection.findUnique({
    where: { id: reflectionId },
    select: { id: true, title: true, maxPoints: true },
  });
  if (!reflection)
    throw new AppError(404, 'Reflection not found. Open a valid reflection and try again.');

  const errors: PointsImportErrorRow[] = detectDuplicateEmails(
    parsed.map((p) => ({ row: p.row, email: p.email })),
  );
  const dupRows = new Set(errors.map((e) => e.row));

  const emails = [...new Set(parsed.map((p) => p.email).filter(Boolean))];
  const students = await prisma.student.findMany({
    where: { email: { in: emails }, ...realActiveStudentWhere },
    select: { id: true, email: true, fullName: true },
  });
  const byEmail = new Map(students.map((s) => [normalizeEmail(s.email), s]));

  const submissions = await prisma.reflectionSubmission.findMany({
    where: {
      reflectionId: reflection.id,
      completedAt: { not: null },
      student: realActiveStudentWhere,
    },
    select: { id: true, studentId: true, student: { select: { email: true, fullName: true } } },
  });
  const submissionByStudentId = new Map(submissions.map((s) => [s.studentId, s]));

  const valid: PointsImportValidRow[] = [];

  for (const p of parsed) {
    if (dupRows.has(p.row)) continue;
    if (!p.email) {
      errors.push({
        row: p.row,
        email: '',
        message: formatImportIssue({
          sheetRow: p.row,
          column: 'Email',
          problem: 'student email is missing',
          expected: 'Enter the student’s login email',
          example: 'student@example.com',
        }),
      });
      continue;
    }
    if (p.reflectionTitle && p.reflectionTitle !== reflection.title) {
      errors.push({
        row: p.row,
        email: p.email,
        message: formatImportIssue({
          sheetRow: p.row,
          column: 'Reflection',
          value: p.reflectionTitle,
          problem: `does not match this reflection (“${reflection.title}”)`,
          expected: `Use “${reflection.title}” or leave the Reflection column blank`,
        }),
      });
      continue;
    }
    const student = byEmail.get(p.email);
    if (!student) {
      errors.push({
        row: p.row,
        email: p.email,
        message: formatImportIssue({
          sheetRow: p.row,
          column: 'Email',
          value: p.email,
          problem: 'no active student matches this email',
          expected: 'Use the exact registration email from Students',
        }),
      });
      continue;
    }
    const submission = submissionByStudentId.get(student.id);
    if (!submission) {
      errors.push({
        row: p.row,
        email: p.email,
        message: formatImportIssue({
          sheetRow: p.row,
          column: 'Email',
          value: p.email,
          problem: 'this student has not completed this reflection yet',
          expected: 'Only award points after the student has submitted',
        }),
      });
      continue;
    }
    const points = parsePointsValue(p.pointsRaw);
    if (points == null || Number.isNaN(points)) {
      errors.push({
        row: p.row,
        email: p.email,
        message: formatImportIssue({
          sheetRow: p.row,
          column: 'Points',
          value: String(p.pointsRaw ?? ''),
          problem: 'must be a number',
          expected: `A whole number from 0 to ${reflection.maxPoints}`,
        }),
      });
      continue;
    }
    if (!Number.isInteger(points) || points < 0) {
      errors.push({
        row: p.row,
        email: p.email,
        message: formatImportIssue({
          sheetRow: p.row,
          column: 'Points',
          value: String(points),
          problem: 'must be a non-negative whole number',
          expected: `An integer from 0 to ${reflection.maxPoints}`,
        }),
      });
      continue;
    }
    if (points > reflection.maxPoints) {
      errors.push({
        row: p.row,
        email: p.email,
        message: formatImportIssue({
          sheetRow: p.row,
          column: 'Points',
          value: String(points),
          problem: `exceeds the reflection maximum of ${reflection.maxPoints}`,
          expected: `Enter a value from 0 to ${reflection.maxPoints}`,
        }),
      });
      continue;
    }
    valid.push({
      submissionId: submission.id,
      email: student.email,
      displayName: student.fullName?.trim() || student.email,
      points,
    });
  }

  return { valid, errors, reflection };
}

export async function commitReflectionPointsRows(
  reflectionId: string,
  rows: { submissionId: string; points: number }[],
): Promise<number> {
  let updated = 0;
  for (const row of rows) {
    const result = await prisma.reflectionSubmission.updateMany({
      where: { id: row.submissionId, reflectionId, completedAt: { not: null } },
      data: { points: row.points },
    });
    updated += result.count;
  }
  return updated;
}

export async function writeReflectionPointsSample(reflection: {
  title: string;
  maxPoints: number;
}) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Points');
  sheet.columns = [
    { header: 'Email', key: 'email', width: 28 },
    { header: 'Reflection', key: 'reflection', width: 32 },
    { header: 'Points', key: 'points', width: 10 },
  ];
  sheet.addRow({ email: 'student@example.com', reflection: reflection.title, points: '' });
  sheet.getRow(1).font = { bold: true };
  return workbook;
}
