import path from 'path';
import fs from 'fs';
import { prisma } from './prisma.js';
import { getSettings } from './settings.js';
import { env } from '../config/env.js';
import { AppError } from './errors.js';
import { assertChairmanVideoUrl, tryParseChairmanVideoUrl, type ChairmanPlayback } from './chairman-url.js';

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
  return givenName.trim().toLowerCase().replace(/[^a-z]/g, '');
}

export function normalizeFirstNameKey(fullName: string) {
  return firstNameToken(fullName).toLowerCase().replace(/[^a-z]/g, '');
}

export function mappingNameFromStudent(student: { firstName?: string | null; fullName?: string | null }) {
  if (student.firstName?.trim()) return student.firstName.trim();
  if (student.fullName?.trim()) return firstNameToken(student.fullName);
  return '';
}

export function mappingKeyFromStudent(student: { firstName?: string | null; fullName?: string | null }) {
  if (student.firstName?.trim()) return normalizeGivenNameKey(student.firstName);
  if (student.fullName?.trim()) return normalizeFirstNameKey(student.fullName);
  return '';
}

function findConventionFilename(givenName: string) {
  const trimmed = givenName.trim();
  if (!trimmed) return null;
  const candidates = [`${trimmed}.mp4`, `${trimmed.replace(/\s+/g, '_')}.mp4`];
  for (const name of candidates) {
    if (chairmanFileExists(name)) return name;
  }
  const wanted = new Set(candidates.map((name) => name.toLowerCase()));
  return listChairmanVideoFiles().find((file) => wanted.has(file.toLowerCase())) ?? null;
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
  try {
    return fs.existsSync(chairmanFilePath(filename));
  } catch {
    return false;
  }
}

export function assertChairmanFilename(filename: string) {
  const safe = path.basename(filename.trim());
  if (!safe || safe === '.' || safe === '..') {
    throw new AppError(400, 'Invalid video filename');
  }
  if (!chairmanFileExists(safe)) {
    throw new AppError(400, 'Video file not found');
  }
  return safe;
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
    throw new AppError(400, 'Invalid video filename');
  }
  const wanted = base.toLowerCase().endsWith('.mp4') ? base : `${base}.mp4`;
  const files = listChairmanVideoFiles();
  const match =
    files.find((name) => name === wanted) ??
    files.find((name) => name.toLowerCase() === wanted.toLowerCase());
  if (!match) {
    throw new AppError(400, `Video file not found in media folder: ${wanted}`);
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
  if (mapping.filename && chairmanFileExists(mapping.filename)) {
    return { filename: mapping.filename, url: null, source: 'personalized' };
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
  return path.parse(filename).name.toLowerCase().replace(/[^a-z]/g, '');
}

function isFreeOpenRouterModel(model: string) {
  const id = model.trim();
  return id === 'openrouter/free' || id.endsWith(':free');
}

async function openRouterChatJson(opts: {
  system: string;
  user: string;
  maxTokens: number;
  timeoutMs: number;
}): Promise<unknown | null> {
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  const model = env.OPENROUTER_MODEL.trim();
  if (!apiKey || !isFreeOpenRouterModel(model)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: opts.maxTokens,
        messages: [
          { role: 'system', content: opts.system },
          { role: 'user', content: opts.user },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content?.trim() ?? '';
    const jsonText = text.replace(/^```(?:json)?\s*|\s*```$/g, '');
    return JSON.parse(jsonText) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function lettersOnly(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z]/g, '');
}

async function matchFirstNameKeyWithLlm(firstName: string, keys: string[]): Promise<string | null> {
  if (keys.length === 0) return null;
  const allowed = new Set(keys);
  const parsed = await openRouterChatJson({
    system:
      'Match a student first name to one catalog key. Return JSON only: {"key":"<exact catalog key>"} or {"key":null}. Use a key only for nicknames, spelling variants, or the same given name. Never invent a key.',
    user: JSON.stringify({ firstName, catalogKeys: keys }),
    maxTokens: 64,
    timeoutMs: 4000,
  });
  if (!parsed || typeof parsed !== 'object' || !('key' in parsed)) return null;
  const raw = (parsed as { key?: unknown }).key;
  const key = typeof raw === 'string' ? lettersOnly(raw) : null;
  if (key && allowed.has(key)) return key;
  return null;
}

async function matchFilesToFirstNameKeysWithLlm(files: string[], keys: string[]) {
  if (files.length === 0 || keys.length === 0) return [] as { file: string; key: string }[];
  const allowedFiles = new Map(files.map((file) => [file.toLowerCase(), file]));
  const allowedKeys = new Set(keys);
  const parsed = await openRouterChatJson({
    system:
      'Map video filenames to student first-name keys. Return JSON only: {"matches":[{"file":"<exact filename>","key":"<exact first-name key>"}]}. Map a file only when it is clearly that given name (nickname or spelling variant). Skip non-names. Never invent a key or filename. Each file and each key at most once.',
    user: JSON.stringify({ files, firstNameKeys: keys }),
    maxTokens: 1024,
    timeoutMs: 12000,
  });
  if (!parsed || typeof parsed !== 'object' || !('matches' in parsed)) return [];
  const rows = (parsed as { matches?: unknown }).matches;
  if (!Array.isArray(rows)) return [];

  const usedFiles = new Set<string>();
  const usedKeys = new Set<string>();
  const matches: { file: string; key: string }[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const fileRaw = 'file' in row && typeof row.file === 'string' ? row.file.trim() : '';
    const keyRaw = 'key' in row && typeof row.key === 'string' ? lettersOnly(row.key) : '';
    const file = allowedFiles.get(fileRaw.toLowerCase());
    if (!file || !keyRaw || !allowedKeys.has(keyRaw)) continue;
    if (usedFiles.has(file) || usedKeys.has(keyRaw)) continue;
    usedFiles.add(file);
    usedKeys.add(keyRaw);
    matches.push({ file, key: keyRaw });
  }
  return matches;
}

export async function resolveChairmanVideo(nameForMapping: string): Promise<ResolvedChairmanVideo> {
  const settings = await getSettings();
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
  if (convention) {
    return { filename: convention, url: null, source: 'personalized' };
  }

  if (env.OPENROUTER_API_KEY?.trim()) {
    const catalog = await prisma.chairmanVideo.findMany({
      where: { active: true },
      select: { firstNameKey: true, sourceType: true, filename: true, sourceUrl: true },
    });
    const matchedKey = await matchFirstNameKeyWithLlm(
      nameForMapping.trim() || key,
      catalog.map((row) => row.firstNameKey),
    );
    const fuzzy = catalog.find((row) => row.firstNameKey === matchedKey);
    const fromLlm = fuzzy ? assignmentFromMapping(fuzzy) : null;
    if (fromLlm) return fromLlm;
  }

  if (settings.genericFallbackEnabled && chairmanFileExists(settings.genericVideoFilename)) {
    return { filename: settings.genericVideoFilename, url: null, source: 'generic' };
  }

  return { filename: null, url: null, source: 'none' };
}

export function chairmanAssignment(resolved: ResolvedChairmanVideo) {
  return {
    chairmanVideoFilename: resolved.filename,
    chairmanVideoUrl: resolved.url,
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
    if (!chairmanFileExists(student.chairmanVideoFilename)) {
      console.warn(
        `Chairman video file missing on disk: ${student.chairmanVideoFilename}`,
      );
      return null;
    }
    return {
      mode: 'file',
      url: chairmanMediaPublicPath(student.chairmanVideoFilename),
      provider: 'file',
    };
  }
  return null;
}

async function loadNamedStudents() {
  const rows = await prisma.student.findMany({
    where: { OR: [{ firstName: { not: null } }, { fullName: { not: null } }] },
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

async function applyLlmFileMatches(
  leftoverFiles: string[],
  leftoverKeys: string[],
  keyToFile: Map<string, string>,
  unmatchedFiles: string[],
) {
  if (leftoverFiles.length === 0) return;
  const llmMatches = await matchFilesToFirstNameKeysWithLlm(leftoverFiles, leftoverKeys);
  const matchedFiles = new Set<string>();
  for (const file of leftoverFiles) {
    const match = llmMatches.find((row) => row.file === file);
    if (!match || keyToFile.has(match.key)) continue;
    keyToFile.set(match.key, file);
    matchedFiles.add(file);
  }
  for (const file of leftoverFiles) {
    if (!matchedFiles.has(file)) unmatchedFiles.push(file);
  }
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
}): Promise<ChairmanAutoMapResult> {
  const settings = await getSettings();
  const generic = settings.genericVideoFilename.toLowerCase();
  const files = listChairmanVideoFiles().filter((name) => name.toLowerCase() !== generic);

  const students = await loadNamedStudents();

  const studentsByKey = groupStudentsByFirstName(students);
  const studentKeys = new Set(studentsByKey.keys());
  const { keyToFile, leftoverFiles, unmatchedFiles } = exactFileMatches(files, studentKeys);
  const leftoverKeys = [...studentKeys].filter((key) => !keyToFile.has(key));
  await applyLlmFileMatches(leftoverFiles, leftoverKeys, keyToFile, unmatchedFiles);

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
      issues.push(`Row ${row.rowNumber}: enter a video filename or link`);
      continue;
    }
    const key = importFirstNameKey(firstName, video);
    if (!key) {
      issues.push(
        firstName
          ? `Row ${row.rowNumber}: invalid first name`
          : `Row ${row.rowNumber}: enter a first name (required for links)`,
      );
      continue;
    }
    try {
      byKey.set(key, parseImportVideo(video));
    } catch (err) {
      const message = err instanceof AppError ? err.message : 'invalid video';
      issues.push(`Row ${row.rowNumber}: ${message}`);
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
