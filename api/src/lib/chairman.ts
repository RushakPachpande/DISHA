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

export function normalizeFirstNameKey(fullName: string) {
  return firstNameToken(fullName).toLowerCase().replace(/[^a-z]/g, '');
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

function isFreeOpenRouterModel(model: string) {
  const id = model.trim();
  return id === 'openrouter/free' || id.endsWith(':free');
}

async function matchFirstNameKeyWithLlm(firstName: string, keys: string[]): Promise<string | null> {
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  const model = env.OPENROUTER_MODEL.trim();
  if (!apiKey || keys.length === 0 || !isFreeOpenRouterModel(model)) return null;

  const allowed = new Set(keys);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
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
        max_tokens: 64,
        messages: [
          {
            role: 'system',
            content:
              'Match a student first name to one catalog key. Return JSON only: {"key":"<exact catalog key>"} or {"key":null}. Use a key only for nicknames, spelling variants, or the same given name. Never invent a key.',
          },
          {
            role: 'user',
            content: JSON.stringify({ firstName, catalogKeys: keys }),
          },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content?.trim() ?? '';
    const jsonText = text.replace(/^```(?:json)?\s*|\s*```$/g, '');
    const parsed = JSON.parse(jsonText) as { key?: unknown };
    const key =
      typeof parsed.key === 'string' ? parsed.key.trim().toLowerCase().replace(/[^a-z]/g, '') : null;
    if (key && allowed.has(key)) return key;
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveChairmanVideo(fullName: string): Promise<ResolvedChairmanVideo> {
  const settings = await getSettings();
  if (!settings.chairmanVideoEnabled) {
    return { filename: null, url: null, source: 'disabled' };
  }

  const key = normalizeFirstNameKey(fullName);
  if (key) {
    const mapped = await prisma.chairmanVideo.findFirst({
      where: { firstNameKey: key, active: true },
    });
    const fromExact = mapped ? assignmentFromMapping(mapped) : null;
    if (fromExact) return fromExact;
  }

  const token = firstNameToken(fullName);
  if (token) {
    const convention = `${token}.mp4`;
    if (chairmanFileExists(convention)) {
      return { filename: convention, url: null, source: 'personalized' };
    }
  }

  if (env.OPENROUTER_API_KEY?.trim()) {
    const catalog = await prisma.chairmanVideo.findMany({
      where: { active: true },
      select: { firstNameKey: true, sourceType: true, filename: true, sourceUrl: true },
    });
    const matchedKey = await matchFirstNameKeyWithLlm(
      token || key,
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
    return {
      mode: 'file',
      url: `/api/chairman/media/${encodeURIComponent(student.chairmanVideoFilename)}`,
      provider: 'file',
    };
  }
  return null;
}

export { assertChairmanVideoUrl };
