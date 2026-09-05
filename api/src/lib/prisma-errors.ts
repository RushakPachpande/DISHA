import { Prisma } from '../generated/prisma/client.js';
import { AppError } from './errors.js';

export function mapPrismaError(err: unknown): unknown {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const target = err.meta?.target;
    const fields = Array.isArray(target)
      ? (target as string[])
      : typeof target === 'string'
        ? [target]
        : [];
    if (fields.includes('email')) {
      return new AppError(409, 'An account with this email already exists', 'DUPLICATE_EMAIL');
    }
    if (fields.includes('phone')) {
      return new AppError(
        409,
        'An account with this phone number already exists',
        'DUPLICATE_PHONE',
      );
    }
    if (fields.some((f) => f.includes('studentId') || f.includes('sessionId'))) {
      return new AppError(
        409,
        'Attendance has already been marked for this session',
        'DUPLICATE_ATTENDANCE',
      );
    }
    if (
      (fields.includes('date') && fields.includes('name')) ||
      fields.some((f) => f.includes('attendance_sessions_date_name'))
    ) {
      return new AppError(409, 'A session with this name already exists on this date', 'DUPLICATE');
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
    return new AppError(409, 'Duplicate value not allowed', 'DUPLICATE');
  }
  return err;
}
