import type { Server as HttpServer } from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import * as IORedis from 'ioredis';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { corsOriginCallback } from '../lib/cors-origin.js';
import { socketAuthMiddleware } from './auth.js';
import { setSocketServer } from './emitter.js';
import { joinDefaultRooms, registerRoomHandlers } from './rooms.js';
import type {
  ClientToServerEvents,
  InterServerEvents,
  ServerToClientEvents,
  SocketData,
} from './types.js';

type AppServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

type RedisClient = {
  status: string;
  connect(): Promise<unknown>;
  duplicate(): RedisClient;
  quit(): Promise<unknown>;
};

const RedisCtor = (IORedis.Redis ?? IORedis.default) as unknown as new (
  url: string,
  options?: object,
) => RedisClient;

let io: AppServer | null = null;
let adapterPubClient: RedisClient | null = null;
let adapterSubClient: RedisClient | null = null;
let closing = false;

async function attachRedisAdapter(server: AppServer) {
  if (!env.REDIS_URL) {
    console.warn('[socket] REDIS_URL not set — using in-memory adapter');
    return;
  }
  let pubClient: RedisClient | null = null;
  let subClient: RedisClient | null = null;
  try {
    pubClient = new RedisCtor(env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
      connectTimeout: 5_000,
    });
    subClient = pubClient.duplicate();
    await Promise.all([pubClient.connect(), subClient.connect()]);
    server.adapter(createAdapter(pubClient, subClient));
    adapterPubClient = pubClient;
    adapterSubClient = subClient;
    console.log('[socket] Redis adapter attached');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[socket] Redis adapter failed — using in-memory (${message})`);
    try {
      await pubClient?.quit();
    } catch {
      // ignore
    }
    try {
      await subClient?.quit();
    } catch {
      // ignore
    }
    adapterPubClient = null;
    adapterSubClient = null;
  }
}

export async function attachSocketServer(httpServer: HttpServer): Promise<AppServer> {
  const server = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  >(httpServer, {
    path: '/socket.io',
    cors: {
      origin: corsOriginCallback,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  await attachRedisAdapter(server);
  server.use(socketAuthMiddleware);

  server.on('connection', async (socket) => {
    try {
      await joinDefaultRooms(socket);
      registerRoomHandlers(socket);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[socket] join failed for ${socket.id}: ${message}`);
      socket.disconnect(true);
    }
  });

  io = server;
  setSocketServer(server);
  console.log('[socket] Socket.IO listening on /socket.io');
  return server;
}

export function getIo(): AppServer | null {
  return io;
}

/** Idempotent: close Socket.IO and quit Redis adapter clients. */
export async function closeSocketServer(): Promise<void> {
  if (closing) return;
  closing = true;

  const current = io;
  io = null;
  setSocketServer(null);

  if (current) {
    try {
      await new Promise<void>((resolve) => {
        current.close(() => resolve());
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[socket] close failed: ${message}`);
    }
  }

  const pub = adapterPubClient;
  const sub = adapterSubClient;
  adapterPubClient = null;
  adapterSubClient = null;

  for (const client of [pub, sub]) {
    if (!client) continue;
    try {
      await client.quit();
    } catch {
      // ignore — already closed or never connected
    }
  }

  closing = false;
}

export { getSocketServer } from './emitter.js';
