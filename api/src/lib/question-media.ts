import fs from 'fs';
import path from 'path';
import { env } from '../config/env.js';

const IMAGE_FILENAME = /^[a-zA-Z0-9._-]+\.(png|jpe?g|gif|webp|svg)$/i;

export function questionsMediaDir() {
  return path.resolve(env.MEDIA_DIR, 'questions');
}

export function ensureQuestionsMediaDir() {
  fs.mkdirSync(questionsMediaDir(), { recursive: true });
}

export function questionMediaPublicPath(filename: string) {
  return `/media/questions/${path.basename(filename)}`;
}

export function questionMediaDiskPath(filename: string) {
  return path.join(questionsMediaDir(), path.basename(filename));
}

/** Resolve import/editor image value: URL, /media/questions/…, or bare filename in media/questions. */
export function resolveQuestionImage(
  raw: string | null | undefined,
): { imagePath: string | null; issue?: string } {
  const value = (raw ?? '').trim();
  if (!value) return { imagePath: null };

  if (/^https?:\/\//i.test(value)) {
    return { imagePath: value };
  }

  let filename: string | null = null;
  if (value.startsWith('/media/questions/')) {
    filename = path.basename(value);
  } else if (IMAGE_FILENAME.test(value) && !/[\\/]/.test(value)) {
    filename = value;
  } else {
    return {
      imagePath: null,
      issue: `unsupported image value "${value}" (use URL, /media/questions/file.png, or bare filename)`,
    };
  }

  if (!IMAGE_FILENAME.test(filename)) {
    return { imagePath: null, issue: `unsupported image format: ${filename}` };
  }

  const disk = questionMediaDiskPath(filename);
  if (!fs.existsSync(disk)) {
    return {
      imagePath: null,
      issue: `image not found in media/questions: ${filename}`,
    };
  }

  return { imagePath: questionMediaPublicPath(filename) };
}
