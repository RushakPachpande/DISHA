import path from 'path';
import fs from 'fs';
import { prisma } from './prisma.js';
import { getSettings } from './settings.js';
import { env } from '../config/env.js';
import { AppError } from './errors.js';
import { formatImportIssue } from './user-facing-error.js';
import { realStudentWhere } from './real-student.js';
import {
  assertChairmanVideoUrl,
  tryParseChairmanVideoUrl,
  type ChairmanPlayback,
} from './chairman-url.js';

export type ResolvedChairmanVideo = {
  filename: string | null;
  url: string | null;
  source: 'personalized' | 'generic' | 'disabled' | 'none';
};

export function firstNameToken(fullName: string) {
  const tokens = fullName.trim().split(/\s+/).filter(Boolean);
  const real = tokens.find((token) => token.replace(/[^a-zA-Z]/g, '').length > 1);
  return (real ?? tokens[0] ?? '').replace(/\.+$/, '');
}

export function normalizeGivenNameKey(givenName: string) {
  return givenName
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

export function normalizeFirstNameKey(fullName: string) {
  return firstNameToken(fullName)
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

export function mappingNameFromStudent(student: {
  firstName?: string | null;
  fullName?: string | null;
}) {
  if (student.firstName?.trim()) return student.firstName.trim();
  if (student.fullName?.trim()) return firstNameToken(student.fullName);
  return '';
}

export function mappingKeyFromStudent(student: {
  firstName?: string | null;
  fullName?: string | null;
}) {
  if (student.firstName?.trim()) return normalizeGivenNameKey(student.firstName);
  if (student.fullName?.trim()) return normalizeFirstNameKey(student.fullName);
  return '';
}

function findConventionFilename(givenName: string) {
  const trimmed = givenName.trim();
  if (!trimmed) return null;
  const candidates = [`${trimmed}.mp4`, `${trimmed.replace(/\s+/g, '_')}.mp4`];
  for (const name of candidates) {
    const onDisk = findChairmanFileIgnoreCase(name);
    if (onDisk) return onDisk;
  }
  const key = normalizeGivenNameKey(trimmed);
  if (!key) return null;
  return (
    listChairmanVideoFiles().find(
      (file) => fileStemToFirstNameKey(file) === key && !isGenericStem(file),
    ) ?? null
  );
}

function isGenericStem(filename: string) {
  return fileStemToFirstNameKey(filename) === 'generic';
}

function resolveGenericFallbackFilename(configured: string): string | null {
  return (
    findChairmanFileIgnoreCase(configured) ??
    listChairmanVideoFiles().find((file) => isGenericStem(file)) ??
    null
  );
}

export function chairmanDir() {
  return path.resolve(env.MEDIA_DIR, 'chairman');
}

export function chairmanMediaPublicPath(filename: string) {
  return `/media/chairman/${encodeURIComponent(path.basename(filename))}`;
}

export function chairmanFilePath(filename: string) {
  const safe = path.basename(filename);
  return path.join(chairmanDir(), safe);
}

export function chairmanFileExists(filename: string) {
  return Boolean(findChairmanFileIgnoreCase(filename));
}

/** Actual on-disk name in media/chairman, matching `filename` case-insensitively. */
export function findChairmanFileIgnoreCase(filename: string): string | null {
  const wanted = path.basename(filename).trim().toLowerCase();
  if (!wanted) return null;
  return listChairmanVideoFiles().find((name) => name.toLowerCase() === wanted) ?? null;
}

export function assertChairmanFilename(filename: string) {
  const safe = path.basename(filename.trim());
  if (!safe || safe === '.' || safe === '..') {
    throw new AppError(
      400,
      'Invalid video filename. Use the exact name of a file already uploaded under Chairman videos (for example video.mp4).',
    );
  }
  const onDisk = findChairmanFileIgnoreCase(safe);
  if (!onDisk) {
    throw new AppError(
      400,
      `Video file “${safe}” was not found in Chairman uploads. Upload the file first, or choose a filename from the uploaded list.`,
    );
  }
  return onDisk;
}

export function listChairmanVideoFiles() {
  const dir = chairmanDir();
  if (!fs.existsSync(dir)) return [] as string[];
  return fs
    .readdirSync(dir)
    .filter((name) => {
      if (!name.toLowerCase().endsWith('.mp4')) return false;
      try {
        return fs.statSync(path.join(dir, name)).isFile();
      } catch {
        return false;
      }
    })
    .sort((a, b) => a.localeCompare(b));
}

export function resolveImportedMediaFilename(raw: string) {
  const normalized = raw.trim().replace(/\\/g, '/');
  const base = path.basename(normalized);
  if (!base || base === '.' || base === '..') {
    throw new AppError(
      400,
      'Invalid video filename. Use the exact name of a file already uploaded under Chairman videos (for example video.mp4).',
    );
  }
  const wanted = base.toLowerCase().endsWith('.mp4') ? base : `${base}.mp4`;
  const files = listChairmanVideoFiles();
  const match =
    files.find((name) => name === wanted) ??
    files.find((name) => name.toLowerCase() === wanted.toLowerCase());
  if (!match) {
    throw new AppError(
      400,
      `Video file “${wanted}” was not found in Chairman uploads. Upload the file first, or pick a filename from the uploaded list.`,
    );
  }
  return match;
}

function assignmentFromMapping(mapping: {
  sourceType: 'FILE' | 'URL';
  filename: string | null;
  sourceUrl: string | null;
}): ResolvedChairmanVideo | null {
  if (mapping.sourceType === 'URL') {
    if (!mapping.sourceUrl || !tryParseChairmanVideoUrl(mapping.sourceUrl)) return null;
    return { filename: null, url: mapping.sourceUrl, source: 'personalized' };
  }
  if (mapping.filename) {
    const onDisk = findChairmanFileIgnoreCase(mapping.filename);
    if (onDisk) return { filename: onDisk, url: null, source: 'personalized' };
  }
  return null;
}

export type ChairmanAutoMapMode = 'overwrite' | 'unassigned';

export type ChairmanAutoMapResult = {
  mappingsCreated: number;
  mappingsUpdated: number;
  studentsUpdated: number;
  unmatchedFiles: string[];
  unmatchedStudents: string[];
};

type NamedStudent = {
  id: string;
  fullName: string;
  firstNameKey: string;
  chairmanVideoFilename: string | null;
  chairmanVideoUrl: string | null;
};

function fileStemToFirstNameKey(filename: string) {
  return path
    .parse(filename)
    .name.toLowerCase()
    .replace(/[^a-z]/g, '');
}

export async function resolveChairmanVideo(
  nameForMapping: string,
  courseId?: string | null,
): Promise<ResolvedChairmanVideo> {
  if (!courseId) {
    return { filename: null, url: null, source: 'disabled' };
  }
  const settings = await getSettings(courseId);
  if (!settings.chairmanVideoEnabled) {
    return { filename: null, url: null, source: 'disabled' };
  }

  const key = normalizeGivenNameKey(nameForMapping);
  if (key) {
    const mapped = await prisma.chairmanVideo.findFirst({
      where: { firstNameKey: key, active: true },
    });
    const fromExact = mapped ? assignmentFromMapping(mapped) : null;
    if (fromExact) return fromExact;
  }

  const convention = findConventionFilename(nameForMapping);
  if (convention && !isGenericStem(convention)) {
    return { filename: convention, url: null, source: 'personalized' };
  }

  const generic = resolveGenericFallbackFilename(settings.genericVideoFilename);
  if (generic) {
    return { filename: generic, url: null, source: 'generic' };
  }

  return { filename: null, url: null, source: 'none' };
}

export function chairmanAssignment(resolved: ResolvedChairmanVideo) {
  return {
    chairmanVideoFilename: resolved.filename,
    chairmanVideoUrl: resolved.url,
  };
}

export async function ensureStudentChairmanAssignment<
  T extends {
    id: string;
    firstName: string | null;
    fullName: string | null;
    courseId?: string | null;
    chairmanVideoFilename: string | null;
    chairmanVideoUrl: string | null;
    chairmanVideoViewed?: boolean;
    chairmanVideoPlaybackEnded?: boolean;
  },
>(student: T): Promise<T> {
  if (student.chairmanVideoViewed) return student;
  const mappingName = mappingNameFromStudent(student);
  if (!mappingName) return student;
  const resolved = await resolveChairmanVideo(mappingName, student.courseId);
  if (!resolved.filename && !resolved.url) return student;
  const assignment = chairmanAssignment(resolved);
  const same =
    student.chairmanVideoFilename === assignment.chairmanVideoFilename &&
    student.chairmanVideoUrl === assignment.chairmanVideoUrl;
  if (same) return student;
  await prisma.student.update({
    where: { id: student.id },
    data: {
      ...assignment,
      chairmanVideoPlaybackEnded: false,
    },
  });
  return {
    ...student,
    ...assignment,
    chairmanVideoPlaybackEnded: false,
  };
}

export function chairmanPlaybackForStudent(student: {
  chairmanVideoFilename: string | null;
  chairmanVideoUrl: string | null;
}): ChairmanPlayback | null {
  if (student.chairmanVideoUrl) {
    return tryParseChairmanVideoUrl(student.chairmanVideoUrl);
  }
  if (student.chairmanVideoFilename) {
    const onDisk = findChairmanFileIgnoreCase(student.chairmanVideoFilename);
    if (!onDisk) {
      console.warn(`Chairman video file missing on disk: ${student.chairmanVideoFilename}`);
      return null;
    }
    return {
      mode: 'file',
      url: chairmanMediaPublicPath(onDisk),
      provider: 'file',
    };
  }
  return null;
}

async function loadNamedStudents() {
  const rows = await prisma.student.findMany({
    where: { ...realStudentWhere, OR: [{ firstName: { not: null } }, { fullName: { not: null } }] },
    select: {
      id: true,
      firstName: true,
      fullName: true,
      chairmanVideoFilename: true,
      chairmanVideoUrl: true,
    },
  });
  return rows.flatMap((row) => {
    const firstNameKey = mappingKeyFromStudent(row);
    if (!firstNameKey || !row.fullName) return [];
    return [{ ...row, fullName: row.fullName, firstNameKey }];
  });
}

function groupStudentsByFirstName(students: NamedStudent[]) {
  const byKey = new Map<string, NamedStudent[]>();
  for (const student of students) {
    const list = byKey.get(student.firstNameKey) ?? [];
    list.push(student);
    byKey.set(student.firstNameKey, list);
  }
  return byKey;
}

function exactFileMatches(files: string[], studentKeys: Set<string>) {
  const keyToFile = new Map<string, string>();
  const leftoverFiles: string[] = [];
  const unmatchedFiles: string[] = [];
  for (const file of files) {
    const key = fileStemToFirstNameKey(file);
    if (!key) {
      unmatchedFiles.push(file);
      continue;
    }
    if (!studentKeys.has(key)) {
      leftoverFiles.push(file);
      continue;
    }
    if (keyToFile.has(key)) {
      unmatchedFiles.push(file);
      continue;
    }
    keyToFile.set(key, file);
  }
  return { keyToFile, leftoverFiles, unmatchedFiles };
}

async function persistAutoMap(
  mode: ChairmanAutoMapMode,
  keyToFile: Map<string, string>,
  studentsByKey: Map<string, NamedStudent[]>,
) {
  const existing = await prisma.chairmanVideo.findMany({ select: { firstNameKey: true } });
  const existingKeys = new Set(existing.map((row) => row.firstNameKey));
  let mappingsCreated = 0;
  let mappingsUpdated = 0;
  let studentsUpdated = 0;

  for (const [key, filename] of keyToFile) {
    const exists = existingKeys.has(key);
    if (mode === 'overwrite') {
      await prisma.chairmanVideo.upsert({
        where: { firstNameKey: key },
        create: {
          firstNameKey: key,
          filename,
          sourceType: 'FILE',
          sourceUrl: null,
          active: true,
        },
        update: { filename, sourceType: 'FILE', sourceUrl: null, active: true },
      });
      if (exists) mappingsUpdated += 1;
      else mappingsCreated += 1;
    } else if (!exists) {
      await prisma.chairmanVideo.create({
        data: {
          firstNameKey: key,
          filename,
          sourceType: 'FILE',
          sourceUrl: null,
          active: true,
        },
      });
      mappingsCreated += 1;
    }

    const candidates = studentsByKey.get(key) ?? [];
    const ids =
      mode === 'overwrite'
        ? candidates.map((student) => student.id)
        : candidates
            .filter((student) => !student.chairmanVideoFilename && !student.chairmanVideoUrl)
            .map((student) => student.id);
    if (ids.length === 0) continue;
    const result = await prisma.student.updateMany({
      where: { id: { in: ids } },
      data: { chairmanVideoFilename: filename, chairmanVideoUrl: null },
    });
    studentsUpdated += result.count;
  }

  return { mappingsCreated, mappingsUpdated, studentsUpdated };
}

export async function autoMapChairmanVideos(opts: {
  mode: ChairmanAutoMapMode;
  courseId: string;
}): Promise<ChairmanAutoMapResult> {
  const settings = await getSettings(opts.courseId);
  const generic = settings.genericVideoFilename.toLowerCase();
  const files = listChairmanVideoFiles().filter((name) => name.toLowerCase() !== generic);

  const students = await loadNamedStudents();

  const studentsByKey = groupStudentsByFirstName(students);
  const studentKeys = new Set(studentsByKey.keys());
  const { keyToFile, leftoverFiles, unmatchedFiles } = exactFileMatches(files, studentKeys);
  unmatchedFiles.push(...leftoverFiles);

  const persisted = await persistAutoMap(opts.mode, keyToFile, studentsByKey);
  const unmatchedStudents = [
    ...new Set(students.filter((s) => !keyToFile.has(s.firstNameKey)).map((s) => s.fullName)),
  ].sort((a, b) => a.localeCompare(b));

  return {
    ...persisted,
    unmatchedFiles: [...new Set(unmatchedFiles)].sort((a, b) => a.localeCompare(b)),
    unmatchedStudents,
  };
}

export type ChairmanImportRow = {
  firstName: string;
  video: string;
  rowNumber: number;
};

export type ChairmanImportResult = {
  created: number;
  updated: number;
  studentsUpdated: number;
  issues: string[];
};

type ImportSource = {
  sourceType: 'FILE' | 'URL';
  filename: string | null;
  sourceUrl: string | null;
};

function looksLikeVideoUrl(raw: string) {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return true;
  return /^(www\.)?(drive\.google\.com|docs\.google\.com|youtube\.com|youtu\.be|onedrive\.live\.com|1drv\.ms)/i.test(
    trimmed,
  );
}

function parseImportVideo(video: string): ImportSource {
  const trimmed = video.trim();
  if (looksLikeVideoUrl(trimmed)) {
    const href = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return { sourceType: 'URL', filename: null, sourceUrl: assertChairmanVideoUrl(href) };
  }
  return { sourceType: 'FILE', filename: resolveImportedMediaFilename(trimmed), sourceUrl: null };
}

function assignmentFromImport(source: ImportSource) {
  return {
    chairmanVideoFilename: source.sourceType === 'FILE' ? source.filename : null,
    chairmanVideoUrl: source.sourceType === 'URL' ? source.sourceUrl : null,
  };
}

function stripVideoExtension(raw: string) {
  return raw.trim().replace(/\.mp4$/i, '');
}

function importFirstNameKey(firstName: string, video: string): string | null {
  const cleaned = stripVideoExtension(firstName);
  if (cleaned) return normalizeGivenNameKey(cleaned) || null;
  if (looksLikeVideoUrl(video)) return null;
  const stem = stripVideoExtension(path.basename(video.trim().replace(/\\/g, '/')));
  return stem ? normalizeGivenNameKey(stem) || null : null;
}

export async function importChairmanMappings(opts: {
  mode: ChairmanAutoMapMode;
  rows: ChairmanImportRow[];
}): Promise<ChairmanImportResult> {
  const issues: string[] = [];
  const byKey = new Map<string, ImportSource>();

  for (const row of opts.rows) {
    const firstName = row.firstName.trim();
    const video = row.video.trim();
    if (!firstName && !video) continue;
    if (!video) {
      issues.push(
        formatImportIssue({
          sheetRow: row.rowNumber,
          column: 'Video',
          problem: 'filename or link is missing',
          expected: 'Enter an uploaded video filename or an https video URL',
        }),
      );
      continue;
    }
    const key = importFirstNameKey(firstName, video);
    if (!key) {
      issues.push(
        firstName
          ? formatImportIssue({
              sheetRow: row.rowNumber,
              column: 'First name',
              value: firstName,
              problem: 'could not be normalized into a valid mapping key',
              expected: 'Use letters only (student given name), without punctuation',
            })
          : formatImportIssue({
              sheetRow: row.rowNumber,
              column: 'First name',
              problem: 'first name is required when the video is a link',
              expected: 'Enter the student’s given/first name for URL mappings',
            }),
      );
      continue;
    }
    try {
      byKey.set(key, parseImportVideo(video));
    } catch (err) {
      const message = err instanceof AppError ? err.message : 'invalid video';
      issues.push(
        formatImportIssue({
          sheetRow: row.rowNumber,
          column: 'Video',
          value: video,
          problem: message,
          expected: 'Use a file already uploaded under Chairman videos, or a valid https URL',
        }),
      );
    }
  }

  const studentsByKey = groupStudentsByFirstName(await loadNamedStudents());
  const existing = await prisma.chairmanVideo.findMany({ select: { firstNameKey: true } });
  const existingKeys = new Set(existing.map((row) => row.firstNameKey));
  let created = 0;
  let updated = 0;
  let studentsUpdated = 0;

  for (const [key, source] of byKey) {
    const exists = existingKeys.has(key);
    if (opts.mode === 'overwrite') {
      await prisma.chairmanVideo.upsert({
        where: { firstNameKey: key },
        create: { firstNameKey: key, ...source, active: true },
        update: { ...source, active: true },
      });
      if (exists) updated += 1;
      else created += 1;
    } else if (!exists) {
      await prisma.chairmanVideo.create({
        data: { firstNameKey: key, ...source, active: true },
      });
      created += 1;
    }

    const candidates = studentsByKey.get(key) ?? [];
    const ids =
      opts.mode === 'overwrite'
        ? candidates.map((student) => student.id)
        : candidates
            .filter((student) => !student.chairmanVideoFilename && !student.chairmanVideoUrl)
            .map((student) => student.id);
    if (ids.length === 0) continue;
    const result = await prisma.student.updateMany({
      where: { id: { in: ids } },
      data: assignmentFromImport(source),
    });
    studentsUpdated += result.count;
  }

  return { created, updated, studentsUpdated, issues };
}

export { assertChairmanVideoUrl };
