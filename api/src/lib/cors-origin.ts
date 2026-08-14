import { env } from '../config/env.js';
import { isLocalhostUrl, isPrivateHost, resolveAdminAppUrl, resolveStudentAppUrl } from './app-url.js';

function parseOriginList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

export function staticCorsOrigins(): string[] {
  const listed = parseOriginList(env.CORS_ORIGIN);
  const extra: string[] = [];
  if (isLocalhostUrl(env.STUDENT_APP_URL)) extra.push(resolveStudentAppUrl());
  if (isLocalhostUrl(env.ADMIN_APP_URL)) extra.push(resolveAdminAppUrl());
  return [...new Set([...listed, ...extra])];
}

export function isPrivateNetworkOrigin(origin: string): boolean {
  if (!env.CORS_ALLOW_PRIVATE_NETWORK) return false;
  try {
    const u = new URL(origin);
    const port = u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80;
    return [5173, 5174].includes(port) && isPrivateHost(u.hostname);
  } catch {
    return false;
  }
}

export function isAllowedOrigin(origin: string): boolean {
  const normalized = origin.replace(/\/$/, '');
  if (staticCorsOrigins().includes(normalized)) return true;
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
