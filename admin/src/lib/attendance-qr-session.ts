import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'disha.attendanceQr';
export const ATTENDANCE_QR_WINDOW_NAME = 'disha-attendance-qr';

export interface StoredAttendanceQr {
  sessionId: string;
  sessionName: string;
  qrDataUrl: string;
  deepLink: string | null;
  qrGeneration: number;
  /** Program scope frozen when the QR was issued — projector popups need these for status polls. */
  collegeId?: string;
  courseId?: string;
}

export interface AttendanceSessionInfo {
  id?: string;
  name: string;
  date: string;
  active: boolean;
  markMode?: 'qr' | 'check_in';
  presentCount: number;
  registeredCount: number;
  absentCount: number;
  startsAt: string;
  endsAt: string;
  status: 'inactive' | 'active' | 'closed';
  qrGeneration: number;
}

export interface AttendanceMark {
  id: string;
  studentId?: string;
  studentName: string;
  groupName?: string;
  groupCode?: string;
  collegeName?: string;
  scannedAt: string;
  status?: 'present' | 'absent';
  source?: 'qr' | 'admin' | 'check_in';
  markedByAdminName?: string | null;
}

export interface AbsentStudent {
  id: string;
  studentName: string;
  groupName?: string;
  groupCode?: string;
  collegeName?: string;
  source?: 'qr' | 'admin' | 'check_in' | null;
  scannedAt?: string | null;
  markedByAdminName?: string | null;
}

export interface AttendanceStatusResponse {
  session: AttendanceSessionInfo;
  recentMarks: AttendanceMark[];
  absentStudents: AbsentStudent[];
}

type Listener = () => void;

const listeners = new Set<Listener>();
let cached: StoredAttendanceQr | null | undefined;
let displayWindow: Window | null = null;
let storageBound = false;

function emit() {
  for (const listener of listeners) listener();
}

function parseStored(raw: string | null): StoredAttendanceQr | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredAttendanceQr;
    if (!parsed?.sessionId || !parsed.qrDataUrl) return null;
    return {
      sessionId: parsed.sessionId,
      sessionName: parsed.sessionName ?? '',
      qrDataUrl: parsed.qrDataUrl,
      deepLink: parsed.deepLink ?? null,
      qrGeneration: typeof parsed.qrGeneration === 'number' ? parsed.qrGeneration : 0,
      collegeId: typeof parsed.collegeId === 'string' ? parsed.collegeId : undefined,
      courseId: typeof parsed.courseId === 'string' ? parsed.courseId : undefined,
    };
  } catch {
    return null;
  }
}

/** localStorage is shared across projector popups and tabs; prefer it over per-tab sessionStorage. */
function readFromStorage(): StoredAttendanceQr | null {
  if (typeof window === 'undefined') return null;
  return (
    parseStored(localStorage.getItem(STORAGE_KEY)) ??
    parseStored(sessionStorage.getItem(STORAGE_KEY))
  );
}

function writeThrough(next: StoredAttendanceQr | null) {
  if (typeof window === 'undefined') return;
  if (!next) {
    sessionStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  const raw = JSON.stringify(next);
  sessionStorage.setItem(STORAGE_KEY, raw);
  localStorage.setItem(STORAGE_KEY, raw);
}

function bindStorageListener() {
  if (storageBound || typeof window === 'undefined') return;
  storageBound = true;
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    const next = event.key === null ? readFromStorage() : parseStored(event.newValue);
    cached = next;
    // Keep this tab's sessionStorage aligned with shared localStorage.
    if (next) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(STORAGE_KEY);
    emit();
  });
}

export function getStoredAttendanceQr(): StoredAttendanceQr | null {
  bindStorageListener();
  if (cached === undefined) cached = readFromStorage();
  return cached ?? null;
}

/** Status URL with college/course from the stored QR when the live scope snapshot is missing. */
export function attendanceStatusPath(sessionId: string, roster = false) {
  const params = new URLSearchParams();
  if (roster) params.set('roster', '1');
  const stored = getStoredAttendanceQr();
  if (stored?.sessionId === sessionId && stored.collegeId && stored.courseId) {
    params.set('collegeId', stored.collegeId);
    params.set('courseId', stored.courseId);
  }
  const qs = params.toString();
  return qs
    ? `/api/attendance/admin/${sessionId}/status?${qs}`
    : `/api/attendance/admin/${sessionId}/status`;
}

export function setStoredAttendanceQr(next: StoredAttendanceQr) {
  bindStorageListener();
  cached = next;
  writeThrough(next);
  emit();
}

export function clearStoredAttendanceQr() {
  bindStorageListener();
  cached = null;
  writeThrough(null);
  emit();
}

export function subscribeAttendanceQr(listener: Listener) {
  bindStorageListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useStoredAttendanceQr() {
  return useSyncExternalStore(subscribeAttendanceQr, getStoredAttendanceQr, () => null);
}

export function attendanceDisplayPath(sessionId: string) {
  return `/admin/attendance/${sessionId}/display`;
}

export function openAttendanceDisplayWindow(sessionId: string): Window | null {
  if (displayWindow && !displayWindow.closed) {
    displayWindow.focus();
    return displayWindow;
  }
  const next = window.open(
    attendanceDisplayPath(sessionId),
    ATTENDANCE_QR_WINDOW_NAME,
    'popup=yes,width=960,height=1100,menubar=no,toolbar=no,location=no,status=no',
  );
  if (!next || next.closed) return null;
  displayWindow = next;
  next.focus();
  return next;
}

export function closeAttendanceDisplayWindow() {
  if (displayWindow && !displayWindow.closed) displayWindow.close();
  displayWindow = null;
}

export function clearAttendanceQrSession() {
  clearStoredAttendanceQr();
  closeAttendanceDisplayWindow();
}
