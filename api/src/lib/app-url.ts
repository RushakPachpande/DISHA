import os from 'os';
import { env } from '../config/env.js';

let cachedLanIp: string | null | undefined;

function parseIPv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

export function isPrivateHost(host: string): boolean {
  const lower = host.toLowerCase();
  if (lower === 'localhost') return true;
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
    const host = new URL(url).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function getLanIPv4(): string | null {
  if (cachedLanIp !== undefined) return cachedLanIp;
  const nets = os.networkInterfaces();
  const candidates: string[] = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      if (!isPrivateHost(net.address)) continue;
      candidates.push(net.address);
    }
  }
  cachedLanIp = candidates[0] ?? null;
  return cachedLanIp;
}

function resolveAppUrl(baseUrl: string, fallbackPort: number, lanProtocol?: 'http:' | 'https:'): string {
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
