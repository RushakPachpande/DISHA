import '../config/load-env.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../generated/prisma/client.js';

let pool: Pool | null = null;

export function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required');
  }

  const parsedMax = Number.parseInt(process.env.PG_POOL_MAX ?? '30', 10);
  pool = new Pool({
    connectionString,
    max: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 30,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

export const prisma = createPrismaClient();

/** Idempotent: disconnect Prisma and end the underlying pg Pool. */
export async function closePrisma(): Promise<void> {
  try {
    await prisma.$disconnect();
  } catch {
    // ignore
  }
  const current = pool;
  pool = null;
  if (!current) return;
  try {
    await current.end();
  } catch {
    // ignore
  }
}
