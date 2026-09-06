import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { normalizeEmail } from './normalize.js';
import {
  formatImportIssue,
  missingImportColumnsMessage,
  noWorksheetMessage,
} from './user-facing-error.js';

export type CollegeEmailImportMode = 'overwrite' | 'unassigned';

type ImportRow = { email: string; collegeEmail: string; rowNumber: number };

function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (typeof value === 'object' && 'text' in value && typeof value.text === 'string')
    return value.text.trim();
  return String(value).trim();
}

function headerKey(raw: string) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '');
}

export async function parseCollegeEmailImportFile(file: Express.Multer.File): Promise<ImportRow[]> {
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
  const alias: Record<string, 'email' | 'collegeEmail'> = {
    email: 'email',
    loginemail: 'email',
    studentemail: 'email',
    collegeemail: 'collegeEmail',
    collegeemailid: 'collegeEmail',
    college: 'collegeEmail',
  };

  const hasLogin = headers.some((h) => h && alias[h] === 'email');
  const hasCollege = headers.some((h) => h && alias[h] === 'collegeEmail');
  if (!hasLogin || !hasCollege) {
    throw new AppError(400, missingImportColumnsMessage(['Email', 'CollegeEmail']));
  }

  const rows: ImportRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    let email = '';
    let collegeEmail = '';
    row.eachCell((cell, col) => {
      const key = alias[headers[col] ?? ''];
      if (key === 'email') email = cellText(cell.value);
      if (key === 'collegeEmail') collegeEmail = cellText(cell.value);
    });
    if (!email && !collegeEmail) return;
    rows.push({ email, collegeEmail, rowNumber });
  });
  return rows;
}

export async function importCollegeEmails(input: {
  mode: CollegeEmailImportMode;
  rows: ImportRow[];
}) {
  const errors: string[] = [];
  let updated = 0;
  let skipped = 0;
  const seenLogin = new Set<string>();
  const seenCollege = new Set<string>();

  for (const row of input.rows) {
    const login = normalizeEmail(row.email);
    const college = normalizeEmail(row.collegeEmail);
    if (!login || !login.includes('@')) {
      errors.push(
        formatImportIssue({
          sheetRow: row.rowNumber,
          column: 'Email',
          value: row.email,
          problem: 'is not a valid login email',
          expected: 'A full email address the student uses to sign in',
          example: 'student@example.com',
        }),
      );
      continue;
    }
    if (!college || !college.includes('@')) {
      errors.push(
        formatImportIssue({
          sheetRow: row.rowNumber,
          column: 'CollegeEmail',
          value: row.collegeEmail,
          problem: 'is not a valid college email',
          expected: 'A full college email address',
          example: 'name@college.edu',
        }),
      );
      continue;
    }
    if (seenLogin.has(login)) {
      errors.push(
        formatImportIssue({
          sheetRow: row.rowNumber,
          column: 'Email',
          value: login,
          problem: 'appears more than once in this file',
          expected: 'Each login email only once per upload',
        }),
      );
      continue;
    }
    seenLogin.add(login);
    if (seenCollege.has(college)) {
      errors.push(
        formatImportIssue({
          sheetRow: row.rowNumber,
          column: 'CollegeEmail',
          value: college,
          problem: 'appears more than once in this file',
          expected: 'Each college email only once per upload',
        }),
      );
      continue;
    }
    seenCollege.add(college);

    const student = await prisma.student.findUnique({ where: { email: login } });
    if (!student) {
      errors.push(
        formatImportIssue({
          sheetRow: row.rowNumber,
          column: 'Email',
          value: login,
          problem: 'no active student account uses this login email',
          expected: 'Use the student’s registration/login email exactly as in Students',
        }),
      );
      continue;
    }
    if (input.mode === 'unassigned' && student.collegeEmail) {
      skipped += 1;
      continue;
    }
    if (student.collegeEmail === college) {
      skipped += 1;
      continue;
    }
    const clash = await prisma.student.findFirst({
      where: { collegeEmail: college, id: { not: student.id } },
    });
    if (clash) {
      errors.push(
        formatImportIssue({
          sheetRow: row.rowNumber,
          column: 'CollegeEmail',
          value: college,
          problem: `already assigned to another student (${clash.email})`,
          expected: 'Choose a college email that is not already in use',
        }),
      );
      continue;
    }
    await prisma.student.update({
      where: { id: student.id },
      data: { collegeEmail: college },
    });
    updated += 1;
  }

  return { updated, skipped, errors };
}
