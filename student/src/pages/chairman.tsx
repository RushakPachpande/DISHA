import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Play } from 'lucide-react';
import { AuthShell } from '@/components/auth-shell';
import { BrandMark } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export function ChairmanPage() {
  const { user, refreshMe } = useAuth();
  const navigate = useNavigate();
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ['chairman'],
    queryFn: () =>
      api<{ enabled: boolean; viewed: boolean; filename: string | null; url: string | null }>(
        '/api/students/me/chairman-video',
      ),
  });

  useEffect(() => {
    if (!q.data?.url) return;
    let objectUrl: string | null = null;
    void (async () => {
      try {
        const blob = await api<Blob>(q.data.url!);
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      } catch {
        setSrc(null);
      }
    })();
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [q.data?.url]);

  async function complete() {
    setBusy(true);
    try {
      await api('/api/students/me/chairman-video/complete', { method: 'POST' });
      await refreshMe();
      navigate('/');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell wide>
      <BrandMark variant="hero" subtitle="A welcome from the Chairman" />
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="font-display text-2xl">Welcome, {user?.fullName ?? 'student'}</CardTitle>
          <CardDescription>Welcome to the PGDM Induction Program.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {src ? (
            <div className="overflow-hidden rounded-xl bg-tech-navy">
              <video className="w-full" controls playsInline poster="" src={src} />
            </div>
          ) : q.isPending ? (
            <div className="flex h-48 items-center justify-center rounded-xl bg-muted">
              <Spinner />
            </div>
          ) : (
            <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-xl bg-muted text-muted-foreground">
              <Play />
              <p className="text-sm">A personalized video is not available. You can continue.</p>
            </div>
          )}
          <Button variant="success" size="lg" onClick={() => void complete()} disabled={busy}>
            {busy ? <Spinner data-icon="inline-start" /> : null}
            Continue to group selection
          </Button>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
