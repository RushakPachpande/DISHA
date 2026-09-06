import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Check, Users } from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth-shell';
import { BrandMark } from '@/components/brand';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageEmpty, PageError } from '@/components/page-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { onboardingPath } from '@/lib/onboarding-path';
import { cn } from '@/lib/utils';
import type { Onboarding, PortalUser } from '@/lib/types';

type Group = {
  id: string;
  name: string;
  code: string;
  capacity: number;
  memberCount: number;
  full: boolean;
};

export function GroupSelectPage() {
  const { refreshMe, applyMe } = useAuth();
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
      const res = await api<{ message: string; user: PortalUser; onboarding: Onboarding }>(
        '/api/students/me/group-selection',
        {
          method: 'POST',
          body: JSON.stringify({ groupId: selected.id }),
        },
      );
      applyMe({ user: res.user, onboarding: res.onboarding });
      toast.success(res.message);
      navigate(onboardingPath(res.onboarding.nextStep));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GROUP_LOCKED') {
        const data = err.data as { user?: PortalUser; onboarding?: Onboarding } | undefined;
        if (data?.user) applyMe({ user: data.user, onboarding: data.onboarding ?? null });
        else await refreshMe();
        navigate('/');
        return;
      }
      toast.error(err instanceof ApiError ? err.message : 'Could not join group');
    } finally {
      setBusy(false);
      setSelected(null);
    }
  }

  const groups = q.data?.groups ?? [];
  const allFull = groups.length > 0 && groups.every((g) => g.full);

  return (
    <AuthShell wide>
      <BrandMark variant="hero" subtitle="Choose your squad" />
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="font-display text-2xl">Choose Your Squad</CardTitle>
          <CardDescription>Your group will represent you throughout the induction.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {q.isPending ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Skeleton className="h-28" />
              <Skeleton className="h-28" />
            </div>
          ) : q.isError ? (
            <PageError
              message={q.error instanceof Error ? q.error.message : 'Could not load groups.'}
            />
          ) : groups.length === 0 ? (
            <PageEmpty
              title="No groups yet"
              description="Please wait for an administrator to publish groups."
              icon={Users}
            />
          ) : (
            <>
              {allFull ? (
                <Alert variant="destructive">
                  All groups are currently full. Please contact the administrator.
                </Alert>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                {groups.map((g) => {
                  const picking = selected?.id === g.id;
                  const pct = g.capacity > 0 ? Math.round((g.memberCount / g.capacity) * 100) : 0;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      disabled={g.full}
                      onClick={() => setSelected(g)}
                      className={cn(
                        'lift-card flex flex-col gap-3 rounded-xl border bg-card p-4 text-left disabled:opacity-50',
                        picking && 'ring-brand-gradient bg-brand-green/10',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="flex items-center gap-2 font-display text-lg font-semibold">
                          {picking ? <Check className="text-brand-green" /> : <Users />}
                          {g.name}
                        </span>
                        <Badge variant={g.full ? 'warning' : 'success'}>
                          {g.full ? 'Full' : 'Available'}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {g.memberCount} / {g.capacity} members
                      </p>
                      <Progress value={pct} />
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={`Lock in ${selected?.name ?? 'this group'}?`}
        description="Once confirmed, you cannot change your group unless an administrator makes an exception."
        confirmLabel={busy ? 'Joining…' : 'Confirm group'}
        cancelLabel="Go back"
        variant="warning"
        loading={busy}
        onConfirm={() => void confirm()}
      />
    </AuthShell>
  );
}
