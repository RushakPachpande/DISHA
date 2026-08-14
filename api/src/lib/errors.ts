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

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ error: err.message, code: err.code, ...err.details });
  }
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.message || 'Upload failed', code: err.code });
  }
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation failed',
      details: err.flatten(),
    });
  }
  const mapped = mapPrismaError(err);
  if (mapped instanceof AppError) {
    return res.status(mapped.statusCode).json({ error: mapped.message, code: mapped.code });
  }
  if (mapped instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation failed',
      details: mapped.flatten(),
    });
  }
  console.error(mapped);
  return res.status(500).json({ error: 'Internal server error' });
}
