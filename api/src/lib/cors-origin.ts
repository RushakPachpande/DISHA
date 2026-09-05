import { env } from '../config/env.js';
import { getLanIPv4s, isLoopbackHost, isPrivateHost } from './app-url.js';

const VITE_DEV_PORTS = new Set([5173, 5174]);

export function parseOriginList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function toOrigin(raw: string): string | null {
  try {
    const withScheme = raw.includes('://') ? raw : `http://${raw}`;
    return new URL(withScheme).origin;
  } catch {
    return null;
  }
}

function originWithHost(base: URL, hostname: string, protocol: string): string | null {
  try {
    const next = new URL(base.origin);
    next.protocol = protocol;
    next.hostname = hostname;
    if (base.port) next.port = base.port;
    return next.origin;
  } catch {
    return null;
  }
}

function viteDevPort(url: URL): boolean {
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  return VITE_DEV_PORTS.has(port);
}

export function expandOriginVariants(raw: string, lanIps: string[]): string[] {
  const origin = toOrigin(raw);
  if (!origin) return [];
  const url = new URL(origin);
  const hosts = new Set<string>([url.hostname]);
  if (isLoopbackHost(url.hostname)) {
    hosts.add('localhost');
    hosts.add('127.0.0.1');
    hosts.add('::1');
    for (const ip of lanIps) hosts.add(ip);
  }
  const protocols = viteDevPort(url) ? (['http:', 'https:'] as const) : ([url.protocol] as const);
  const out = new Set<string>();
  for (const host of hosts) {
    for (const protocol of protocols) {
      const next = originWithHost(url, host, protocol);
      if (next) out.add(next);
    }
  }
  return [...out];
}

export function collectAllowedOrigins(input: {
  corsOrigin: string;
  studentAppUrl: string;
  adminAppUrl: string;
  lanIps: string[];
}): string[] {
  const mentioned = [
    ...parseOriginList(input.corsOrigin),
    input.studentAppUrl,
    input.adminAppUrl,
  ];
  const allowed = new Set<string>();
  for (const raw of mentioned) {
    for (const origin of expandOriginVariants(raw, input.lanIps)) allowed.add(origin);
  }
  return [...allowed];
}

let cachedOrigins: string[] | undefined;

export function staticCorsOrigins(): string[] {
  if (!cachedOrigins) {
    cachedOrigins = collectAllowedOrigins({
      corsOrigin: env.CORS_ORIGIN,
      studentAppUrl: env.STUDENT_APP_URL,
      adminAppUrl: env.ADMIN_APP_URL,
      lanIps: getLanIPv4s(),
    });
  }
  return cachedOrigins;
}

export function isPrivateNetworkOrigin(origin: string): boolean {
  if (!env.CORS_ALLOW_PRIVATE_NETWORK) return false;
  try {
    const u = new URL(origin);
    const port = u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80;
    return VITE_DEV_PORTS.has(port) && isPrivateHost(u.hostname);
  } catch {
    return false;
  }
}

export function isGlobalCorsEffective(
  allowGlobalCors: boolean,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  return allowGlobalCors && nodeEnv !== 'production';
}

export function isGlobalCorsEnabled(): boolean {
  return isGlobalCorsEffective(env.ALLOW_GLOBAL_CORS);
}

export function isAllowedOrigin(
  origin: string,
  options?: { allowGlobalCors?: boolean; nodeEnv?: string },
): boolean {
  const allowGlobalCors = options?.allowGlobalCors ?? env.ALLOW_GLOBAL_CORS;
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;
  if (isGlobalCorsEffective(allowGlobalCors, nodeEnv)) return true;
  const normalized = toOrigin(origin);
  if (normalized && staticCorsOrigins().includes(normalized)) return true;
  return isPrivateNetworkOrigin(origin);
}

export function corsOriginCallback(
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void,
) {
  if (!origin) return callback(null, true);
  if (isAllowedOrigin(origin)) return callback(null, true);
  console.warn(`CORS rejected origin: ${origin}`);
  callback(new Error('Not allowed by CORS'));
}
