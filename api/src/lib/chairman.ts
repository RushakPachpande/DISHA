import path from 'path';
import fs from 'fs';
import { prisma } from './prisma.js';
import { getSettings } from './settings.js';
import { env } from '../config/env.js';
import { AppError } from './errors.js';

export function normalizeFirstNameKey(fullName: string) {
  const first = fullName.trim().split(/\s+/)[0] ?? '';
  return first.toLowerCase().replace(/[^a-z]/g, '');
}

export function chairmanDir() {
  return path.resolve(env.MEDIA_DIR, 'chairman');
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

export async function resolveChairmanVideo(fullName: string) {
  const settings = await getSettings();
  if (!settings.chairmanVideoEnabled) {
    return { filename: null as string | null, source: 'disabled' as const };
  }

  const key = normalizeFirstNameKey(fullName);
  const mapped = await prisma.chairmanVideo.findFirst({
    where: { firstNameKey: key, active: true },
  });
  if (mapped && chairmanFileExists(mapped.filename)) {
    return { filename: mapped.filename, source: 'personalized' as const };
  }

  const convention = `${fullName.trim().split(/\s+/)[0] ?? ''}.mp4`;
  if (chairmanFileExists(convention)) {
    return { filename: convention, source: 'personalized' as const };
  }

  if (settings.genericFallbackEnabled && chairmanFileExists(settings.genericVideoFilename)) {
    return { filename: settings.genericVideoFilename, source: 'generic' as const };
  }

  return { filename: null as string | null, source: 'none' as const };
}
