import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth';
import { PageHeader } from '@/components/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';

type Field = {
  id: string;
  label: string;
  type: 'text' | 'rating' | 'number' | 'dropdown';
  required: boolean;
  options: string[] | null;
};

type Dash = {
  date: string;
  group: { id: string; name: string | null };
  fields: Field[];
  submission: {
    id: string;
    status: string;
    locked: boolean;
    submittedAt: string | null;
    responses: { fieldId: string; value: string }[];
  } | null;
};

function FieldInput({
  field,
  value,
  disabled,
  onChange,
}: {
  field: Field;
  value: string;
  disabled: boolean;
  onChange: (next: string) => void;
}) {
  if (field.type === 'text') {
    return <Textarea disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} />;
  }
  if (field.type === 'number' || field.type === 'rating') {
    return (
      <Input
        type="number"
        min={field.type === 'rating' ? 1 : undefined}
        max={field.type === 'rating' ? 5 : undefined}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  const options = Array.isArray(field.options) ? field.options : [];
  return (
    <Select disabled={disabled} value={value || undefined} onValueChange={onChange}>
      <SelectTrigger>
        <SelectValue placeholder="Select" />
      </SelectTrigger>
      <SelectContent>
        {options.map((opt) => (
          <SelectItem key={opt} value={opt}>
            {opt}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function MentorDailyPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const isAdmin = user?.role === 'admin';
  const q = useQuery({
    queryKey: ['mentor-daily'],
    queryFn: () => api<Dash>('/api/mentor/dashboard'),
    enabled: !isAdmin,
  });
  const history = useQuery({
    queryKey: ['mentor-daily-history'],
    queryFn: () => api<{ submissions: { id: string; date: string; status: string }[] }>('/api/mentor/dashboard/history'),
    enabled: !isAdmin,
  });
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null);

  useEffect(() => {
    if (!q.data) return;
    const next: Record<string, string> = {};
    for (const field of q.data.fields) next[field.id] = '';
    for (const row of q.data.submission?.responses ?? []) next[row.fieldId] = row.value;
    setValues(next);
  }, [q.data]);

  const locked = q.data?.submission?.locked ?? false;

  async function save(kind: 'draft' | 'submit') {
    setBusy(kind);
    try {
      await api(`/api/mentor/dashboard/${kind === 'draft' ? 'draft' : 'submit'}`, {
        method: kind === 'draft' ? 'PUT' : 'POST',
        body: JSON.stringify({
          date: q.data?.date,
          responses: Object.entries(values).map(([fieldId, value]) => ({ fieldId, value })),
        }),
      });
      await qc.invalidateQueries({ queryKey: ['mentor-daily'] });
      await qc.invalidateQueries({ queryKey: ['mentor-daily-history'] });
      toast.success(kind === 'draft' ? 'Draft saved' : 'Daily dashboard submitted');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Save failed');
    } finally {
      setBusy(null);
    }
  }

  if (isAdmin) {
    return <Navigate to="/admin/daily-dashboard/submissions" replace />;
  }

  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError || !q.data) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{q.error instanceof Error ? q.error.message : 'Could not load dashboard.'}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Daily mentor dashboard"
        description={`${q.data.group.name ?? 'Your group'} · ${formatDisplayDate(q.data.date)}`}
        actions={
          <Badge variant={locked ? 'success' : 'outline'}>
            {q.data.submission?.status === 'submitted' ? 'Submitted' : q.data.submission?.status === 'draft' ? 'Draft' : 'Not started'}
          </Badge>
        }
      />
      <div className="flex flex-col gap-4 rounded-lg border p-4">
        {q.data.fields.map((field) => (
          <div key={field.id} className="flex flex-col gap-1.5">
            <Label>
              {field.label}
              {field.required ? ' *' : ''}
            </Label>
            <FieldInput
              field={field}
              value={values[field.id] ?? ''}
              disabled={locked}
              onChange={(next) => setValues((prev) => ({ ...prev, [field.id]: next }))}
            />
          </div>
        ))}
        <div className="flex gap-2">
          <Button variant="outline" disabled={locked || busy !== null} onClick={() => void save('draft')}>
            {busy === 'draft' ? <Loader2 className="size-4 animate-spin" /> : null}
            Save draft
          </Button>
          <Button disabled={locked || busy !== null} onClick={() => void save('submit')}>
            {busy === 'submit' ? <Loader2 className="size-4 animate-spin" /> : null}
            Submit
          </Button>
        </div>
      </div>
      <div>
        <h2 className="mb-2 font-medium">Previous submissions</h2>
        <div className="flex flex-col gap-1 text-sm">
          {(history.data?.submissions ?? []).map((row) => (
            <p key={row.id} className="text-muted-foreground">
              {formatDisplayDate(row.date)} · {row.status}
            </p>
          ))}
          {(history.data?.submissions ?? []).length === 0 ? (
            <p className="text-muted-foreground">No previous submissions.</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
