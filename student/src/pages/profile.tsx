import { useQuery } from '@tanstack/react-query';
import { LogOut, Trophy, Users } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { PageEmpty } from '@/components/page-state';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export function ProfilePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [logoutOpen, setLogoutOpen] = useState(false);
  const dash = useQuery({
    queryKey: ['dashboard'],
    queryFn: () =>
      api<{ ranks: { individualRank: number | null; groupRank: number | null } }>('/api/students/me/dashboard'),
  });
  const hist = useQuery({
    queryKey: ['history'],
    queryFn: () =>
      api<{
        attempts: { id: string; quizName: string; status: string; score: number | null; maxScore: number }[];
      }>('/api/students/me/history'),
  });
  const ranks = dash.data?.ranks;
  const attempts = hist.data?.attempts ?? [];

  return (
    <div className="enter-up flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="font-display text-2xl">{user?.fullName}</CardTitle>
          <p className="text-sm text-muted-foreground">{user?.specialization?.name ?? 'Specialization pending'}</p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-4 text-sm">
            <span className="flex items-center gap-1.5">
              <Users /> {user?.group?.name ?? 'No group'}
            </span>
            <span className="flex items-center gap-1.5">
              <Trophy /> Individual {ranks?.individualRank ? `#${ranks.individualRank}` : '—'}
            </span>
            <span>Group {ranks?.groupRank ? `#${ranks.groupRank}` : '—'}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Quiz history</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {hist.isPending ? (
            <Skeleton className="h-16" />
          ) : attempts.length === 0 ? (
            <PageEmpty title="No quiz history yet" description="Completed quizzes will appear here." />
          ) : (
            attempts.map((a) => (
              <div key={a.id} className="flex justify-between text-sm">
                <span>{a.quizName}</span>
                <span className="font-semibold">{a.score != null ? `${a.score}/${a.maxScore}` : a.status}</span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Account</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>{user?.email}</p>
          <p>{user?.phone}</p>
          <Separator />
          <Button variant="outline" onClick={() => setLogoutOpen(true)}>
            <LogOut data-icon="inline-start" />
            Logout
          </Button>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={logoutOpen}
        onOpenChange={setLogoutOpen}
        title="Sign out?"
        description="You will need to sign in again to continue."
        confirmLabel="Sign out"
        variant="warning"
        onConfirm={async () => {
          await logout();
          navigate('/login');
        }}
      />
    </div>
  );
}
