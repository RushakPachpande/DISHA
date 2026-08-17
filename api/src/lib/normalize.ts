import { istDateOnly, istYmd } from './ist-date.js';

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function normalizePhone(phone: string) {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export function isValidPhone(phone: string) {
  return /^[6-9]\d{9}$/.test(normalizePhone(phone));
}

export function todayDateOnly(d = new Date()) {
  return istDateOnly(istYmd(d));
}
