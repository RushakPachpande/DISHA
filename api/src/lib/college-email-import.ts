import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { normalizeEmail } from './normalize.js';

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
  if (!sheet) throw new AppError(400, 'The file has no worksheet');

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
      errors.push(`Row ${row.rowNumber}: enter a valid login email`);
      continue;
    }
    if (!college || !college.includes('@')) {
      errors.push(`Row ${row.rowNumber}: enter a valid college email`);
      continue;
    }
    if (seenLogin.has(login)) {
      errors.push(`Row ${row.rowNumber}: duplicate login email in file`);
      continue;
    }
    seenLogin.add(login);
    if (seenCollege.has(college)) {
      errors.push(`Row ${row.rowNumber}: duplicate college email in file`);
      continue;
    }
    seenCollege.add(college);

    const student = await prisma.student.findUnique({ where: { email: login } });
    if (!student) {
      errors.push(`Row ${row.rowNumber}: no student with email ${login}`);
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
      errors.push(`Row ${row.rowNumber}: college email already used by another student`);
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
