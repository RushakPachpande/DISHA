import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { mapPrismaError } from './prisma-errors.js';

export class AppError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public code?: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

function humanizeFieldPath(path: string): string {
  if (!path || path === '_errors') return 'request';
  return path
    .replace(/\[\d+\]/g, '')
    .replace(/\./g, ' › ')
    .replace(/([A-Z])/g, ' $1')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function summarizeZodError(err: ZodError): string {
  const flat = err.flatten();
  const parts: string[] = [];
  for (const msg of flat.formErrors.slice(0, 3)) {
    if (msg) parts.push(msg);
  }
  for (const [field, messages] of Object.entries(flat.fieldErrors)) {
    if (parts.length >= 3) break;
    const first = messages?.[0];
    if (!first) continue;
    parts.push(`${humanizeFieldPath(field)}: ${first}`);
  }
  if (parts.length === 0) {
    const issue = err.issues[0];
    if (issue) {
      const path = issue.path.length ? humanizeFieldPath(issue.path.join('.')) : 'request';
      return `Validation failed — ${path}: ${issue.message}. Check the highlighted fields and try again.`;
    }
    return 'Validation failed. Check the form fields and try again.';
  }
  const more =
    err.issues.length > parts.length ? ` (+${err.issues.length - parts.length} more)` : '';
  return `Validation failed — ${parts.join('; ')}${more}. Fix these fields and try again.`;
}

function multerUserMessage(err: multer.MulterError): string {
  switch (err.code) {
    case 'LIMIT_FILE_SIZE':
      return 'The uploaded file is too large. Reduce the file size and try again, or use Sample Excel / a smaller export.';
    case 'LIMIT_FILE_COUNT':
      return 'Too many files were uploaded. Upload one file at a time.';
    case 'LIMIT_UNEXPECTED_FILE':
      return `Unexpected file field “${err.field || 'file'}”. Use the upload control on this page (field name must match the form).`;
    case 'LIMIT_PART_COUNT':
      return 'The upload has too many parts. Try again with a single file.';
    case 'LIMIT_FIELD_KEY':
    case 'LIMIT_FIELD_VALUE':
    case 'LIMIT_FIELD_COUNT':
      return 'The upload form is too large or has too many fields. Simplify the request and try again.';
    default:
      return err.message?.trim()
        ? `Upload failed: ${err.message}. Check the file type and size, then try again.`
        : 'Upload failed. Check the file type and size, then try again.';
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ error: err.message, code: err.code, ...err.details });
  }
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: multerUserMessage(err), code: err.code });
  }
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: summarizeZodError(err),
      details: err.flatten(),
    });
  }
  const mapped = mapPrismaError(err);
  if (mapped instanceof AppError) {
    return res.status(mapped.statusCode).json({ error: mapped.message, code: mapped.code });
  }
  if (mapped instanceof ZodError) {
    return res.status(400).json({
      error: summarizeZodError(mapped),
      details: mapped.flatten(),
    });
  }
  console.error(mapped);
  return res.status(500).json({
    error:
      'Something went wrong on the server. Please try again. If the problem continues, contact support.',
  });
}
