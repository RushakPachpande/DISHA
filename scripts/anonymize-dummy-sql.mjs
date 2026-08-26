#!/usr/bin/env node
import { createReadStream, createWriteStream } from 'node:fs';
import { access } from 'node:fs/promises';
import readline from 'node:readline';
import { parseArgs } from 'node:util';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const { values } = parseArgs({
  options: {
    in: { type: 'string', short: 'i' },
    out: { type: 'string', short: 'o' },
    'student-password': { type: 'string', default: 'Test@1234' },
    'admin-password': { type: 'string', default: 'Admin@1234' },
    'skip-geo': { type: 'boolean', default: true },
    'skip-audit': { type: 'boolean', default: true },
    'skip-sessions': { type: 'boolean', default: true },
  },
});

function die(message) {
  console.error(message);
  process.exit(1);
}

if (!values.in || !values.out) {
  die(`Usage: node scripts/anonymize-dummy-sql.mjs --in <real-dump.sql> --out <dummy-dump.sql>`);
}

const repoRoot = path.resolve('.');
const inputResolved = path.resolve(values.in);
if (inputResolved.startsWith(repoRoot + path.sep)) {
  console.warn('\nWarning: input SQL file is inside the repository.');
  console.warn('Keep the real dump outside the repo to avoid accidental commits.\n');
}

const studentPasswordHash = await bcrypt.hash(values['student-password'], 10);
const adminPasswordHash = await bcrypt.hash(values['admin-password'], 10);

await access(values.in).catch(() => die(`Input file not found: ${values.in}`));

function splitUnescaped(line, delimiter) {
  const parts = [];
  let current = '';
  let i = 0;
  while (i < line.length) {
    if (line[i] === '\\') {
      if (i + 1 < line.length) {
        current += line[i] + line[i + 1];
        i += 2;
      } else {
        current += line[i];
        i += 1;
      }
    } else if (line[i] === delimiter) {
      parts.push(current);
      current = '';
      i += 1;
    } else {
      current += line[i];
      i += 1;
    }
  }
  parts.push(current);
  return parts;
}

function unescapeCopy(token) {
  return token
    .replace(/\\\\/g, '\\')
    .replace(/\\t/g, '\t')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r');
}

function parseCopyRow(line) {
  return splitUnescaped(line, '\t').map((token) => (token === '\\N' ? null : unescapeCopy(token)));
}

function escapeCopy(value) {
  if (value === null || value === undefined) return '\\N';
  let str = String(value);
  str = str.replace(/\\/g, '\\\\');
  str = str.replace(/\t/g, '\\t');
  str = str.replace(/\n/g, '\\n');
  str = str.replace(/\r/g, '\\r');
  return str;
}

function formatCopyRow(row) {
  return row.map(escapeCopy).join('\t');
}

function buildColMap(columns) {
  return Object.fromEntries(columns.map((name, index) => [name, index]));
}

function padIndex(index) {
  return String(index).padStart(4, '0');
}

function transformStudents(row, colMap, index) {
  const next = [...row];
  const padded = padIndex(index);
  next[colMap.email] = `student${index}@example.local`;
  next[colMap.college_email] = row[colMap.college_email] ? `student${index}.college@example.local` : null;
  next[colMap.phone] = `999999${padded}`;
  next[colMap.full_name] = `Student ${index}`;
  next[colMap.first_name] = 'Student';
  next[colMap.last_name] = String(index);
  next[colMap.medical_condition] = row[colMap.medical_condition] ? 'None' : null;
  next[colMap.emergency_contact_name] = `Parent ${index}`;
  next[colMap.emergency_contact_phone] = `888888${padded}`;
  next[colMap.emergency_contact_relationship] = 'guardian';
  next[colMap.chairman_video_filename] = row[colMap.chairman_video_filename] ? 'Generic.mp4' : null;
  next[colMap.chairman_video_url] = null;
  next[colMap.password_hash] = studentPasswordHash;
  return next;
}

function transformAdminUsers(row, colMap, counters) {
  const next = [...row];
  const role = row[colMap.role];
  let email;
  let name;
  if (role === 'admin') {
    counters.admin += 1;
    email = `admin${counters.admin}@example.local`;
    name = `Admin ${counters.admin}`;
  } else if (role === 'mentor') {
    counters.mentor += 1;
    email = `mentor${counters.mentor}@example.local`;
    name = `Mentor ${counters.mentor}`;
  } else if (role === 'chairman') {
    email = 'chairman@example.local';
    name = 'Chairman';
  } else {
    counters.other += 1;
    email = `user${counters.other}@example.local`;
    name = `User ${counters.other}`;
  }
  next[colMap.email] = email;
  next[colMap.name] = name;
  next[colMap.password_hash] = adminPasswordHash;
  return next;
}

function transformAttendanceRecords(row, colMap) {
  if (!values['skip-geo']) return row;
  const next = [...row];
  next[colMap.latitude] = null;
  next[colMap.longitude] = null;
  next[colMap.accuracy] = null;
  next[colMap.distance_meters] = null;
  return next;
}

function transformReflectionAnswers(row, colMap, index) {
  const next = [...row];
  next[colMap.text] = `Lorem ipsum answer ${index}.`;
  next[colMap.review_notes] = null;
  return next;
}

const targetTables = ['students', 'admin_users', 'attendance_records', 'reflection_answers'];
const skipTables = [];
if (values['skip-sessions']) skipTables.push('auth_sessions');
if (values['skip-audit']) skipTables.push('audit_events');

const inputStream = createReadStream(values.in, { encoding: 'utf8' });
const outputStream = createWriteStream(values.out, { encoding: 'utf8' });
const lineReader = readline.createInterface({ input: inputStream, crlfDelay: Infinity });

let state = 'normal';
let currentTable = null;
let currentColumns = [];
let colMap = null;
const counters = { student: 0, admin: 0, mentor: 0, other: 0, reflection: 0 };
const summary = { written: 0, rewritten: 0, skipped: 0 };

lineReader.on('line', (line) => {
  if (state === 'normal') {
    const copyMatch = line.match(/^COPY\s+public\.(\w+)\s+\(([^)]+)\)\s+FROM\s+stdin;$/);
    if (copyMatch) {
      currentTable = copyMatch[1];
      currentColumns = copyMatch[2].split(',').map((c) => c.trim());
      colMap = buildColMap(currentColumns);
      outputStream.write(line + '\n');
      summary.written += 1;

      if (skipTables.includes(currentTable)) {
        state = 'skip_rows';
      } else if (targetTables.includes(currentTable)) {
        state = 'rewrite_rows';
      } else {
        state = 'passthrough_rows';
      }
      return;
    }
    outputStream.write(line + '\n');
    summary.written += 1;
  } else if (state === 'rewrite_rows') {
    if (line === '\\.') {
      outputStream.write(line + '\n');
      state = 'normal';
      currentTable = null;
      currentColumns = [];
      colMap = null;
      return;
    }

    const row = parseCopyRow(line);
    let nextRow;
    if (currentTable === 'students') {
      counters.student += 1;
      nextRow = transformStudents(row, colMap, counters.student);
    } else if (currentTable === 'admin_users') {
      nextRow = transformAdminUsers(row, colMap, counters);
    } else if (currentTable === 'attendance_records') {
      nextRow = transformAttendanceRecords(row, colMap);
    } else if (currentTable === 'reflection_answers') {
      counters.reflection += 1;
      nextRow = transformReflectionAnswers(row, colMap, counters.reflection);
    } else {
      nextRow = row;
    }

    outputStream.write(formatCopyRow(nextRow) + '\n');
    summary.rewritten += 1;
  } else if (state === 'skip_rows') {
    if (line === '\\.') {
      outputStream.write(line + '\n');
      state = 'normal';
      currentTable = null;
      currentColumns = [];
      colMap = null;
    } else {
      summary.skipped += 1;
    }
  } else if (state === 'passthrough_rows') {
    outputStream.write(line + '\n');
    summary.written += 1;
    if (line === '\\.') {
      state = 'normal';
      currentTable = null;
      currentColumns = [];
      colMap = null;
    }
  }
});

lineReader.on('close', () => {
  outputStream.end(() => {
    console.log('\nAnonymization complete:');
    console.log(`  Output: ${path.resolve(values.out)}`);
    console.log(`  Students rewritten: ${counters.student}`);
    console.log(`  Admins rewritten: ${counters.admin}`);
    console.log(`  Mentors rewritten: ${counters.mentor}`);
    console.log(`  Other admin users rewritten: ${counters.other}`);
    console.log(`  Reflection answers rewritten: ${counters.reflection}`);
    console.log(`  Rows skipped (auth_sessions/audit_events): ${summary.skipped}`);
    console.log(`  Other lines written: ${summary.written}`);
    console.log(`\nStudent login: student1@example.local / ${values['student-password']}`);
    console.log(`Admin login:   admin1@example.local / ${values['admin-password']}`);
    console.log(`Mentor login:  mentor1@example.local / ${values['admin-password']}`);
    console.log(`Chairman:      chairman@example.local / ${values['admin-password']}`);
  });
});
