import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { normalizeEmail } from './normalize.js';
import { realActiveStudentWhere } from './real-student.js';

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
        message: `Duplicate email (also on row ${prev})`,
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
  if (!sheet) throw new AppError(400, 'The file has no worksheet');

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
  if (!reflection) throw new AppError(404, 'Reflection not found');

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
      errors.push({ row: p.row, email: '', message: 'Student email is required' });
      continue;
    }
    if (p.reflectionTitle && p.reflectionTitle !== reflection.title) {
      errors.push({
        row: p.row,
        email: p.email,
        message: `Reflection title must match "${reflection.title}"`,
      });
      continue;
    }
    const student = byEmail.get(p.email);
    if (!student) {
      errors.push({ row: p.row, email: p.email, message: 'Student not found or inactive' });
      continue;
    }
    const submission = submissionByStudentId.get(student.id);
    if (!submission) {
      errors.push({
        row: p.row,
        email: p.email,
        message: 'Student has not completed this reflection',
      });
      continue;
    }
    const points = parsePointsValue(p.pointsRaw);
    if (points == null || Number.isNaN(points)) {
      errors.push({ row: p.row, email: p.email, message: 'Points must be numeric' });
      continue;
    }
    if (!Number.isInteger(points) || points < 0) {
      errors.push({ row: p.row, email: p.email, message: 'Points must be a non-negative integer' });
      continue;
    }
    if (points > reflection.maxPoints) {
      errors.push({
        row: p.row,
        email: p.email,
        message: `Exceeds maximum ${reflection.maxPoints}`,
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
