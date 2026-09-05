import os from 'os';
import { env } from '../config/env.js';

let cachedLanIps: string[] | undefined;

function parseIPv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

export function isLoopbackHost(host: string): boolean {
  const lower = host.toLowerCase().replace(/^\[|\]$/g, '');
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '::1';
}

export function isPrivateHost(host: string): boolean {
  if (isLoopbackHost(host)) return true;
  const nums = parseIPv4(host);
  if (!nums) return false;
  const [a, b] = nums;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

export function isLocalhostUrl(url: string): boolean {
  try {
    return isLoopbackHost(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function getLanIPv4s(): string[] {
  if (cachedLanIps !== undefined) return cachedLanIps;
  const candidates: string[] = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const net of addrs ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      if (!isPrivateHost(net.address) || isLoopbackHost(net.address)) continue;
      candidates.push(net.address);
    }
  }
  cachedLanIps = [...new Set(candidates)];
  return cachedLanIps;
}

export function getLanIPv4(): string | null {
  return getLanIPv4s()[0] ?? null;
}

function resolveAppUrl(
  baseUrl: string,
  fallbackPort: number,
  lanProtocol?: 'http:' | 'https:',
): string {
  const trimmed = baseUrl.replace(/\/$/, '');
  if (!isLocalhostUrl(trimmed)) return trimmed;
  const lanIp = getLanIPv4();
  if (!lanIp) return trimmed;
  try {
    const u = new URL(trimmed);
    u.hostname = lanIp;
    if (!u.port) u.port = String(fallbackPort);
    if (lanProtocol) u.protocol = lanProtocol;
    return u.toString().replace(/\/$/, '');
  } catch {
    return trimmed;
  }
}

export function resolveStudentAppUrl(baseUrl = env.STUDENT_APP_URL): string {
  return resolveAppUrl(baseUrl, 5173, 'https:');
}

export function resolveAdminAppUrl(baseUrl = env.ADMIN_APP_URL): string {
  return resolveAppUrl(baseUrl, 5174);
}
