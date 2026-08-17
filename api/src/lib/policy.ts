import fs from 'fs';
import path from 'path';
import { env } from '../config/env.js';
import { getSettings } from './settings.js';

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
  const safe = path.basename(original).replace(/[^\w.\-]/g, '_');
  if (!safe.toLowerCase().endsWith('.pdf')) {
    return `${safe.replace(/\.[^.]+$/, '') || 'policy'}.pdf`;
  }
  return safe;
}

export async function publicRegistrationPolicy() {
  const settings = await getSettings();
  const filename = settings.registrationPolicyFilename;
  const fileReady = Boolean(filename && policyFileExists(filename));
  return {
    enabled: settings.registrationPolicyEnabled,
    label: settings.registrationPolicyLabel,
    message: settings.registrationPolicyMessage,
    url: fileReady ? `/api/public/policies/${encodeURIComponent(filename!)}` : null,
  };
}
