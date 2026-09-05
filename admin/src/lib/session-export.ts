import { api } from './api';

export const EXPORT_DISABLED_HINT =
  'Deactivate the session and wait until at least one student has marked.';

export function canExportSession(session: { active: boolean; presentCount: number }) {
  return !session.active && session.presentCount >= 1;
}

export function sessionExportFilename(session: { date: string; name: string }) {
  const day = session.date.slice(0, 10);
  const slug =
    session.name
      .trim()
      .replace(/[^\w]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'session';
  return `attendance-${day}-${slug}`;
}

export async function downloadSessionExport(
  sessionId: string,
  filename: string,
  format: 'xlsx' | 'csv',
) {
  const blob = await api<Blob>(`/api/attendance/admin/${sessionId}/export?format=${format}`);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.${format}`;
  a.click();
  URL.revokeObjectURL(url);
}
