import type { Request, Response } from 'express';
import rateLimit, { ipKeyGenerator, type Options } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { verifyToken } from './jwt.js';
import { getRedis, isRedisReady } from './redis.js';

const PLEASE_WAIT = 'Please wait while we process your request...';

function pleaseWaitHandler(_req: Request, res: Response) {
  res.setHeader('Retry-After', '1');
  res.status(429).json({ error: PLEASE_WAIT });
}

function userOrIpKey(req: Request): string {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    try {
      const payload = verifyToken(header.slice(7));
      return `${payload.role}:${payload.sub}`;
    } catch {
      // Fall through to IP — invalid tokens still share NAT-friendly IP buckets.
    }
  }
  return ipKeyGenerator(req.ip ?? 'unknown');
}

function buildLimiter(
  prefix: string,
  options: Pick<Partial<Options>, 'windowMs' | 'limit' | 'skip' | 'keyGenerator'>,
) {
  const redis = isRedisReady() ? getRedis() : null;
  const store =
    redis != null
      ? new RedisStore({
          prefix,
          sendCommand: (command: string, ...args: string[]) =>
            redis.call(command, ...args) as Promise<RedisReply>,
        })
      : undefined;

  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: true,
    keyGenerator: options.keyGenerator ?? userOrIpKey,
    skip: options.skip,
    handler: pleaseWaitHandler,
    ...(store ? { store } : {}),
  });
}

/** Generous per-user (or IP) limit for general API traffic. */
export function createGlobalApiLimiter() {
  return buildLimiter('rl:api:', {
    windowMs: 60_000,
    limit: 180,
    skip: (req) => {
      const pathname = req.originalUrl.split('?')[0] ?? '';
      return (
        req.method === 'GET' &&
        (pathname.includes('/chairman/media/') || pathname.startsWith('/media/chairman/'))
      );
    },
  });
}

/** Stricter IP-based limit for login/register; refresh skipped. */
export function createAuthLimiter() {
  return buildLimiter('rl:auth:', {
    windowMs: 60_000,
    limit: 60,
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? 'unknown'),
    skip: (req) => req.method === 'POST' && req.path === '/refresh',
  });
}

/** Tighter per-user limit for hot mutation paths (attendance mark, submits). */
export function createHeavyMutationLimiter() {
  return buildLimiter('rl:heavy:', {
    windowMs: 60_000,
    limit: 60,
    skip: (req) => req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS',
  });
}
