import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BrandMark } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type Group = {
  id: string;
  name: string;
  code: string;
  capacity: number;
  memberCount: number;
  full: boolean;
};

export function GroupSelectPage() {
  const { refreshMe } = useAuth();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<Group | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ['groups'],
    queryFn: () => api<{ groups: Group[] }>('/api/groups'),
  });

  async function confirm() {
    if (!selected) return;
    setBusy(true);
    try {
      const res = await api<{ message: string }>('/api/students/me/group-selection', {
        method: 'POST',
        body: JSON.stringify({ groupId: selected.id }),
      });
      await refreshMe();
      toast.success(res.message);
      navigate('/');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not join group');
    } finally {
      setBusy(false);
    }
  }

  const groups = q.data?.groups ?? [];
  const allFull = groups.length > 0 && groups.every((g) => g.full);

  return (
    <div className="mx-auto flex min-h-svh max-w-md flex-col p-4">
      <BrandMark variant="hero" subtitle="Choose your group" />
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Choose your group</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {allFull ? (
            <p className="text-sm text-destructive">
              All groups are currently full. Please contact the administrator.
            </p>
          ) : null}
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              disabled={g.full}
              onClick={() => setSelected(g)}
              className="flex items-center justify-between rounded-lg border px-3 py-3 text-left disabled:opacity-50"
            >
              <span className="font-medium">{g.name}</span>
              <span className="text-sm text-muted-foreground">
                {g.memberCount} / {g.capacity} {g.full ? '— FULL' : ''}
              </span>
            </button>
          ))}
        </CardContent>
      </Card>
      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm group</DialogTitle>
          </DialogHeader>
          <p className="text-sm">
            Once you select a group, you cannot change it later. Join {selected?.name}?
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)}>
              Go back
            </Button>
            <Button disabled={busy} onClick={() => void confirm()}>
              {busy ? 'Joining…' : 'Confirm'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
