import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { isMutatingAdminRole } from './jwt.js';

export const confirmAdminPasswordSchema = z.object({
  password: z.string().min(1),
});

export async function verifyActingAdminPassword(adminId: string, password: string) {
  const actor = await prisma.adminUser.findUnique({ where: { id: adminId } });
  if (!actor || !actor.isActive || !isMutatingAdminRole(actor.role)) {
    throw new AppError(401, 'Confirm your admin password to continue. Sign in again if needed.');
  }
  const ok = await bcrypt.compare(password, actor.passwordHash);
  if (!ok) throw new AppError(401, 'Password is incorrect', 'INVALID_PASSWORD');
}
