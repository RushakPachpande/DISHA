import { Prisma } from '@prisma/client';
import { AppError } from './errors.js';

export function mapPrismaError(err: unknown): unknown {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const fields = Array.isArray(err.meta?.target) ? (err.meta.target as string[]) : [];
    if (fields.includes('email')) {
      return new AppError(409, 'An account with this email already exists', 'DUPLICATE_EMAIL');
    }
    if (fields.includes('phone')) {
      return new AppError(409, 'An account with this phone number already exists', 'DUPLICATE_PHONE');
    }
    if (fields.some((f) => f.includes('studentId') || f.includes('sessionId'))) {
      return new AppError(409, 'Attendance has already been marked for this session', 'DUPLICATE_ATTENDANCE');
    }
    if (fields.includes('name')) {
      return new AppError(409, 'A record with this name already exists', 'DUPLICATE');
    }
    if (fields.includes('code')) {
      return new AppError(409, 'A record with this code already exists', 'DUPLICATE');
    }
    if (fields.includes('firstNameKey') || fields.includes('first_name_key')) {
      return new AppError(409, 'A mapping for this first name already exists', 'DUPLICATE');
    }
    if (fields.includes('date')) {
      return new AppError(409, 'An attendance session already exists for this date', 'DUPLICATE');
    }
    return new AppError(409, 'Duplicate value not allowed', 'DUPLICATE');
  }
  return err;
}
