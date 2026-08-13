import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { api, API_URL } from '@/lib/api';

const types = [
  ['students', 'Students'],
  ['attendance', 'Attendance'],
  ['quizzes', 'Quizzes'],
  ['groups', 'Groups'],
  ['overall-individual', 'Overall individual'],
  ['overall-group', 'Overall group'],
] as const;

export function ReportsPage() {
  const quizzes = useQuery({ queryKey: ['quizzes'], queryFn: () => api<{ quizzes: { id: string; name: string }[] }>('/api/quizzes') });

  async function download(type: string, format: 'xlsx' | 'csv') {
    const quizId = quizzes.data?.quizzes[0]?.id;
    const qs = new URLSearchParams({ type, format });
    if (quizId && type.startsWith('daily')) qs.set('quizId', quizId);
    const blob = await api<Blob>(`/api/reports/export?${qs.toString()}`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${type}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Reports</h1>
      <p className="text-sm text-muted-foreground">Download Excel or CSV operational reports.</p>
      <div className="flex flex-col gap-2">
        {types.map(([type, label]) => (
          <div key={type} className="flex items-center justify-between rounded-lg border bg-card px-3 py-2">
            <span>{label}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => void download(type, 'xlsx')}>XLSX</Button>
              <Button size="sm" variant="outline" onClick={() => void download(type, 'csv')}>CSV</Button>
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">API origin {API_URL || '(proxied)'}</p>
    </div>
  );
}
