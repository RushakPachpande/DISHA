import * as IORedis from 'ioredis';
import { env } from '../config/env.js';

const RedisCtor = (IORedis.Redis ?? IORedis.default) as unknown as new (
  url: string,
  options?: object,
) => {
  status: string;
  on(event: string, listener: (...args: never[]) => void): unknown;
  connect(): Promise<unknown>;
  call(command: string, ...args: string[]): Promise<unknown>;
  quit(): Promise<unknown>;
};

type RedisClient = InstanceType<typeof RedisCtor>;

const CONNECT_TIMEOUT_MS = 5_000;

let client: RedisClient | null = null;
let ready = false;
let initPromise: Promise<RedisClient | null> | null = null;

export function isRedisReady(): boolean {
  return Boolean(client && ready && client.status === 'ready');
}

export function getRedis(): RedisClient | null {
  return client;
}

function attachLifecycle(redis: RedisClient) {
  redis.on('ready', () => {
    ready = true;
  });
  redis.on('close', () => {
    ready = false;
  });
  redis.on('end', () => {
    ready = false;
  });
  redis.on('error', (...args: never[]) => {
    ready = false;
    const err = args[0] as Error | undefined;
    console.warn(`[redis] ${err?.message ?? 'error'}`);
  });
}

/**
 * Connect once at boot and wait until ready (or timeout/fail).
 * Failures fall back to in-memory rate limits — callers must check isRedisReady().
 */
export async function initRedis(): Promise<RedisClient | null> {
  if (isRedisReady()) return client;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (!env.REDIS_URL) {
      console.warn('[redis] REDIS_URL not set — rate limits use in-memory store');
      return null;
    }

    if (!client) {
      client = new RedisCtor(env.REDIS_URL, {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        lazyConnect: true,
        connectTimeout: CONNECT_TIMEOUT_MS,
      });
      attachLifecycle(client);
    }

    try {
      if (client.status !== 'ready') {
        await Promise.race([
          client.connect(),
          new Promise<never>((_, reject) => {
            setTimeout(
              () => reject(new Error(`connect timed out after ${CONNECT_TIMEOUT_MS}ms`)),
              CONNECT_TIMEOUT_MS,
            );
          }),
        ]);
      }
      ready = client.status === 'ready';
      if (!ready) throw new Error(`unexpected status: ${client.status}`);
      console.log('[redis] connected');
      return client;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[redis] connect failed — falling back to memory rate limits (${message})`);
      ready = false;
      try {
        await client.quit();
      } catch {
        // ignore
      }
      client = null;
      return null;
    }
  })();

  try {
    return await initPromise;
  } finally {
    initPromise = null;
  }
}

/** Idempotent: quit the shared Redis client used for rate limits. */
export async function closeRedis(): Promise<void> {
  const current = client;
  client = null;
  ready = false;
  initPromise = null;
  if (!current) return;
  try {
    await current.quit();
  } catch {
    // ignore — already closed
  }
}
