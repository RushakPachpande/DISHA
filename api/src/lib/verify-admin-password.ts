import bcrypt from 'bcryptjs';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';

export async function verifyActingAdminPassword(adminId: string, password: string) {
  const actor = await prisma.adminUser.findUnique({ where: { id: adminId } });
  if (!actor || !actor.isActive || actor.role !== 'admin') {
    throw new AppError(401, 'Unauthorized');
  }
  const ok = await bcrypt.compare(password, actor.passwordHash);
  if (!ok) throw new AppError(401, 'Password is incorrect', 'INVALID_PASSWORD');
}
