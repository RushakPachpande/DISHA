import fs from 'fs';
import path from 'path';
import { env } from '../config/env.js';
import { getSettings, type AppSettings } from './settings.js';

export function policiesDir() {
  return path.resolve(env.MEDIA_DIR, 'policies');
}

export function ensurePoliciesDir() {
  fs.mkdirSync(policiesDir(), { recursive: true });
}

export function policyFilePath(filename: string) {
  const safe = path.basename(filename);
  return path.join(policiesDir(), safe);
}

export function policyFileExists(filename: string) {
  try {
    return fs.existsSync(policyFilePath(filename));
  } catch {
    return false;
  }
}

export function sanitizePolicyFilename(original: string) {
  const safe = path.basename(original).replace(/[^\w.-]+/g, '_');
  if (!safe.toLowerCase().endsWith('.pdf')) {
    return `${safe.replace(/\.[^.]+$/, '') || 'policy'}.pdf`;
  }
  return safe;
}

export function tryParsePolicyUrl(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function resolvePolicyPublicUrl(settings: AppSettings) {
  if (settings.registrationPolicySourceType === 'URL') {
    return tryParsePolicyUrl(settings.registrationPolicySourceUrl ?? '');
  }
  const filename = settings.registrationPolicyFilename;
  if (!filename || !policyFileExists(filename)) return null;
  return `/api/public/policies/${encodeURIComponent(filename)}`;
}

export async function publicRegistrationPolicy(courseId: string) {
  const settings = await getSettings(courseId);
  return {
    enabled: settings.registrationPolicyEnabled,
    label: settings.registrationPolicyLabel,
    message: settings.registrationPolicyMessage,
    url: resolvePolicyPublicUrl(settings),
  };
}
