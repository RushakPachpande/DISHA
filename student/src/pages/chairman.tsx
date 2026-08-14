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

type Playback = {
  mode: 'file' | 'embed' | 'direct';
  url: string;
  provider: 'file' | 'youtube' | 'gdrive' | 'onedrive' | 'direct';
};

type ChairmanVideoResponse = {
  enabled: boolean;
  viewed: boolean;
  filename: string | null;
  playback: Playback | null;
};

export function ChairmanPage() {
  const { user, refreshMe } = useAuth();
  const navigate = useNavigate();
  const [fileSrc, setFileSrc] = useState<string | null>(null);
  const [fileFailed, setFileFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ['chairman'],
    queryFn: () => api<ChairmanVideoResponse>('/api/students/me/chairman-video'),
  });

  const playback = q.data?.playback ?? null;

  useEffect(() => {
    if (playback?.mode !== 'file') {
      setFileSrc(null);
      setFileFailed(false);
      return;
    }
    let objectUrl: string | null = null;
    setFileFailed(false);
    void (async () => {
      try {
        const blob = await api<Blob>(playback.url);
        objectUrl = URL.createObjectURL(blob);
        setFileSrc(objectUrl);
      } catch {
        setFileSrc(null);
        setFileFailed(true);
      }
    })();
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [playback]);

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

  const videoSrc = playback?.mode === 'file' ? fileSrc : playback?.mode === 'direct' ? playback.url : null;
  const embedSrc = playback?.mode === 'embed' ? playback.url : null;

  return (
    <AuthShell wide>
      <BrandMark variant="hero" subtitle="A welcome from the Chairman" />
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="font-display text-2xl">Welcome, {user?.fullName ?? 'student'}</CardTitle>
          <CardDescription>Welcome to the PGDM Induction Program.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {embedSrc ? (
            <div className="aspect-video overflow-hidden rounded-xl bg-tech-navy">
              <iframe
                className="h-full w-full"
                src={embedSrc}
                title="Chairman welcome"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
          ) : videoSrc ? (
            <div className="overflow-hidden rounded-xl bg-tech-navy">
              <video className="w-full" controls playsInline src={videoSrc} />
            </div>
          ) : q.isPending || (playback?.mode === 'file' && !fileSrc && !fileFailed) ? (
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
