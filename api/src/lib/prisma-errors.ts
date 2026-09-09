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
      return new AppError(
        409,
        'An account with this email already exists. Sign in with that email, or use a different email address.',
        'DUPLICATE_EMAIL',
      );
    }
    if (fields.includes('phone')) {
      return new AppError(
        409,
        'An account with this phone number already exists. Use a different phone number, or sign in to the existing account.',
        'DUPLICATE_PHONE',
      );
    }
    if (fields.some((f) => f.includes('studentId') || f.includes('sessionId'))) {
      return new AppError(
        409,
        'Attendance has already been marked for this session. You do not need to scan again.',
        'DUPLICATE_ATTENDANCE',
      );
    }
    if (
      (fields.includes('date') && fields.includes('name')) ||
      fields.some((f) => f.includes('attendance_sessions_date_name'))
    ) {
      return new AppError(
        409,
        'A session with this name already exists on this date. Choose a different session name or date.',
        'DUPLICATE',
      );
    }
    if (fields.includes('name')) {
      return new AppError(
        409,
        'A record with this name already exists. Choose a different name and try again.',
        'DUPLICATE',
      );
    }
    if (fields.includes('code')) {
      return new AppError(
        409,
        'A record with this code already exists. Choose a different code and try again.',
        'DUPLICATE',
      );
    }
    if (fields.includes('firstNameKey') || fields.includes('first_name_key')) {
      return new AppError(
        409,
        'A chairman video mapping for this first name already exists. Edit the existing mapping or use a different first name.',
        'DUPLICATE',
      );
    }
    if (fields.includes('collegeEmail') || fields.some((f) => f.includes('college_email'))) {
      return new AppError(
        409,
        'This college email is already assigned to another student. Use a different college email.',
        'DUPLICATE',
      );
    }
    if (
      fields.some((f) => f.toLowerCase().includes('quiz') && f.toLowerCase().includes('student'))
    ) {
      return new AppError(
        409,
        'This student already has an attempt for this quiz. Refresh the page or open the existing attempt.',
        'DUPLICATE',
      );
    }
    const label = fields.length ? fields.join(', ') : 'this value';
    return new AppError(
      409,
      `This ${label} is already in use. Change the conflicting value and try again.`,
      'DUPLICATE',
    );
  }

  // Global login-email uniqueness trigger (cross-table)
  if (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    err.code === 'P2010' &&
    typeof err.message === 'string' &&
    err.message.includes('DUPLICATE_LOGIN_EMAIL')
  ) {
    return new AppError(
      409,
      'An account with this email already exists. Sign in with that email, or use a different email address.',
      'DUPLICATE_EMAIL',
    );
  }
  if (err instanceof Error && /DUPLICATE_LOGIN_EMAIL/.test(err.message)) {
    return new AppError(
      409,
      'An account with this email already exists. Sign in with that email, or use a different email address.',
      'DUPLICATE_EMAIL',
    );
  }

  return err;
}
