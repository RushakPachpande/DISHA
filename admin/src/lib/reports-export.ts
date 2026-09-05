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

export async function downloadReportExport(
  type: string,
  format: 'xlsx' | 'csv',
  filenameBase = type,
  extraQuery?: Record<string, string | undefined>,
) {
  const params = new URLSearchParams({ type, format });
  if (extraQuery) {
    for (const [key, value] of Object.entries(extraQuery)) {
      if (value) params.set(key, value);
    }
  }
  await downloadApiBlob(`/api/reports/export?${params.toString()}`, `${filenameBase}.${format}`);
}

export function exportFilenameSlug(name: string, fallback: string) {
  return (
    name
      .trim()
      .replace(/[^\w]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback
  );
}
