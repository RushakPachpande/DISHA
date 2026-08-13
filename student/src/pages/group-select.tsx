import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check } from 'lucide-react';
import { BrandMark } from '@/components/brand';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ThemeToggle } from '@/components/theme-toggle';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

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
      setSelected(null);
    }
  }

  const groups = q.data?.groups ?? [];
  const allFull = groups.length > 0 && groups.every((g) => g.full);

  return (
    <div className="relative mx-auto flex min-h-svh max-w-md flex-col p-4 md:max-w-2xl">
      <ThemeToggle className="absolute top-3 right-3" />
      <BrandMark variant="hero" subtitle="Choose your group" />
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Choose your group</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2">
          {allFull ? (
            <Alert variant="destructive" className="sm:col-span-2">
              All groups are currently full. Please contact the administrator.
            </Alert>
          ) : null}
          {groups.map((g) => {
            const picking = selected?.id === g.id;
            return (
              <button
                key={g.id}
                type="button"
                disabled={g.full}
                onClick={() => setSelected(g)}
                className={cn(
                  'flex items-center justify-between rounded-lg border px-3 py-3 text-left transition-[border-color,box-shadow] duration-150 hover:border-primary/30 hover:shadow-sm disabled:opacity-50',
                  picking && 'border-brand-green bg-brand-green/10',
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  {picking ? <Check className="size-4 text-brand-green" /> : null}
                  {g.name}
                </span>
                <Badge variant={g.full ? 'warning' : 'outline'}>
                  {g.memberCount} / {g.capacity}
                  {g.full ? ' Full' : ''}
                </Badge>
              </button>
            );
          })}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title="Confirm group"
        description={`Once you select a group, you cannot change it later. Join ${selected?.name ?? 'this group'}?`}
        confirmLabel={busy ? 'Joining…' : 'Confirm'}
        cancelLabel="Go back"
        variant="warning"
        loading={busy}
        onConfirm={() => void confirm()}
      />
    </div>
  );
}
