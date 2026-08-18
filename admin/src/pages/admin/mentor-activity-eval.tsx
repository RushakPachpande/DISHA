import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError } from '@/lib/api';

type EvalPayload = {
  activity: {
    id: string;
    name: string;
    description: string | null;
    type: 'individual' | 'group' | 'both';
    maxIndividualMarks: number | null;
    maxGroupMarks: number | null;
    activityDate: string;
  };
  group: { id: string; name: string | null };
  evaluation: {
    status: string;
    locked: boolean;
    submittedAt: string | null;
    individual: { studentId: string; fullName: string; email: string; marks: number | null; remarks: string | null }[];
    group: { marks: number | null; remarks: string | null } | null;
  };
};

export function MentorActivityEvalPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['mentor-activity', id],
    queryFn: () => api<EvalPayload>(`/api/mentor/activities/${id}`),
    enabled: Boolean(id),
  });
  const [individual, setIndividual] = useState<Record<string, { marks: string; remarks: string }>>({});
  const [groupMarks, setGroupMarks] = useState('');
  const [groupRemarks, setGroupRemarks] = useState('');
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null);

  useEffect(() => {
    const data = q.data;
    if (!data) return;
    const next: Record<string, { marks: string; remarks: string }> = {};
    for (const row of data.evaluation.individual) {
      next[row.studentId] = {
        marks: row.marks == null ? '' : String(row.marks),
        remarks: row.remarks ?? '',
      };
    }
    setIndividual(next);
    setGroupMarks(data.evaluation.group?.marks == null ? '' : String(data.evaluation.group.marks));
    setGroupRemarks(data.evaluation.group?.remarks ?? '');
  }, [q.data]);

  const locked = q.data?.evaluation.locked ?? false;

  async function save(kind: 'draft' | 'submit') {
    if (!id) return;
    const data = q.data;
    if (!data) return;
    setBusy(kind);
    try {
      const body = {
        individual: data.evaluation.individual.map((row) => ({
          studentId: row.studentId,
          marks: Number(individual[row.studentId]?.marks ?? 0),
          remarks: individual[row.studentId]?.remarks || null,
        })).filter((row) => individual[row.studentId]?.marks !== ''),
        group:
          data.evaluation.group == null
            ? undefined
            : groupMarks === ''
              ? null
              : { marks: Number(groupMarks), remarks: groupRemarks || null },
      };
      await api(`/api/mentor/activities/${id}/${kind === 'draft' ? 'draft' : 'submit'}`, {
        method: kind === 'draft' ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
      await qc.invalidateQueries({ queryKey: ['mentor-activity', id] });
      await qc.invalidateQueries({ queryKey: ['mentor-activities'] });
      toast.success(kind === 'draft' ? 'Draft saved' : 'Evaluation submitted');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Save failed');
    } finally {
      setBusy(null);
    }
  }

  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError || !q.data) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{q.error instanceof Error ? q.error.message : 'Activity not found.'}</AlertDescription>
      </Alert>
    );
  }

  const activity = q.data.activity;
  return (
    <div className="flex flex-col gap-4">
      <Button variant="ghost" className="w-fit" asChild>
        <Link to="/admin/activities">
          <ArrowLeft /> Back
        </Link>
      </Button>
      <PageHeader
        title={activity.name}
        description={`${activity.type} · ${q.data.group.name ?? 'Your group'}${locked ? ' · Locked' : ''}`}
      />
      {activity.description ? <p className="text-sm text-muted-foreground">{activity.description}</p> : null}

      {q.data.evaluation.individual.length > 0 ? (
        <div className="flex flex-col gap-3 rounded-lg border p-4">
          <h2 className="font-medium">Individual marks (max {activity.maxIndividualMarks})</h2>
          {q.data.evaluation.individual.map((row) => (
            <div key={row.studentId} className="grid gap-2 sm:grid-cols-[1fr_6rem_1fr] sm:items-center">
              <p className="text-sm font-medium">{row.fullName}</p>
              <Input
                type="number"
                min={0}
                max={activity.maxIndividualMarks ?? undefined}
                disabled={locked}
                value={individual[row.studentId]?.marks ?? ''}
                onChange={(e) =>
                  setIndividual((prev) => ({
                    ...prev,
                    [row.studentId]: { marks: e.target.value, remarks: prev[row.studentId]?.remarks ?? '' },
                  }))
                }
              />
              <Input
                placeholder="Remarks"
                disabled={locked}
                value={individual[row.studentId]?.remarks ?? ''}
                onChange={(e) =>
                  setIndividual((prev) => ({
                    ...prev,
                    [row.studentId]: { marks: prev[row.studentId]?.marks ?? '', remarks: e.target.value },
                  }))
                }
              />
            </div>
          ))}
        </div>
      ) : null}

      {q.data.evaluation.group ? (
        <div className="flex flex-col gap-2 rounded-lg border p-4">
          <h2 className="font-medium">Group marks (max {activity.maxGroupMarks})</h2>
          <Label>Marks</Label>
          <Input
            type="number"
            min={0}
            max={activity.maxGroupMarks ?? undefined}
            disabled={locked}
            value={groupMarks}
            onChange={(e) => setGroupMarks(e.target.value)}
          />
          <Label>Remarks</Label>
          <Textarea disabled={locked} value={groupRemarks} onChange={(e) => setGroupRemarks(e.target.value)} />
        </div>
      ) : null}

      <div className="flex gap-2">
        <Button variant="outline" disabled={locked || busy !== null} onClick={() => void save('draft')}>
          {busy === 'draft' ? <Loader2 className="size-4 animate-spin" /> : null}
          Save draft
        </Button>
        <Button disabled={locked || busy !== null} onClick={() => void save('submit')}>
          {busy === 'submit' ? <Loader2 className="size-4 animate-spin" /> : null}
          Submit evaluation
        </Button>
      </div>
    </div>
  );
}
