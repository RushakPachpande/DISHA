import { api } from './api';

export async function downloadApiBlob(path: string, filename: string) {
  const blob = await api<Blob>(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadReportExport(type: string, format: 'xlsx' | 'csv', filenameBase = type) {
  await downloadApiBlob(`/api/reports/export?type=${encodeURIComponent(type)}&format=${format}`, `${filenameBase}.${format}`);
}

export function exportFilenameSlug(name: string, fallback: string) {
  return name.trim().replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
}
