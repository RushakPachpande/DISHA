import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Play } from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth-shell';
import { BrandMark } from '@/components/brand';
import { ChairmanPlayer } from '@/components/chairman-player';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type Playback = {
  mode: 'file' | 'embed' | 'direct';
  url: string;
  provider: 'file' | 'youtube' | 'gdrive' | 'onedrive' | 'direct';
  videoId?: string;
};

function mediaSrcWithToken(url: string, token: string) {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}access_token=${encodeURIComponent(token)}`;
}

type ChairmanVideoResponse = {
  enabled: boolean;
  viewed: boolean;
  playbackEnded: boolean;
  filename: string | null;
  playback: Playback | null;
};

export function ChairmanPage() {
  const { user, refreshMe, token } = useAuth();
  const navigate = useNavigate();
  const [playError, setPlayError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localEnded, setLocalEnded] = useState(false);
  const markingEnded = useRef(false);
  const q = useQuery({
    queryKey: ['chairman'],
    queryFn: () => api<ChairmanVideoResponse>('/api/students/me/chairman-video'),
  });

  const playback = q.data?.playback ?? null;

  async function markEnded() {
    if (localEnded || q.data?.playbackEnded || markingEnded.current) return;
    markingEnded.current = true;
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await api('/api/students/me/chairman-video/progress', {
            method: 'POST',
            body: JSON.stringify({ ended: true }),
          });
          setLocalEnded(true);
          return;
        } catch (err) {
          const retryable = !(err instanceof ApiError) || err.status >= 500;
          if (!retryable || attempt === 2) {
            toast.error(
              err instanceof ApiError
                ? err.message
                : 'Could not record that you finished the video. Play it through again.',
            );
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        }
      }
    } finally {
      markingEnded.current = false;
    }
  }

  async function complete() {
    setBusy(true);
    try {
      await api('/api/students/me/chairman-video/complete', { method: 'POST' });
      await refreshMe();
      navigate('/');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Watch the full video to continue');
    } finally {
      setBusy(false);
    }
  }

  const nativeSrc =
    playback?.mode === 'file' && token
      ? mediaSrcWithToken(playback.url, token)
      : playback?.mode === 'direct'
        ? playback.url
        : null;
  const youtubeId = playback?.provider === 'youtube' ? playback.videoId : undefined;
  const driveEmbed =
    playback?.provider === 'gdrive' || playback?.provider === 'onedrive' ? playback.url : null;
  const youtubeFallbackEmbed = playback?.provider === 'youtube' && !youtubeId ? playback.url : null;
  const watched = Boolean(q.data?.playbackEnded) || localEnded;
  const canContinue =
    q.isPending
      ? false
      : playback?.mode === 'file' || playback?.mode === 'direct'
        ? playError || !nativeSrc || watched
        : true;

  return (
    <AuthShell player>
      <BrandMark variant="hero" subtitle="A welcome from the Chairman" />
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="font-display text-2xl">Welcome, {user?.fullName ?? 'student'}</CardTitle>
          <CardDescription>Welcome to the PGDM Induction Program.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {youtubeId ? (
            <ChairmanPlayer provider="youtube" videoId={youtubeId} />
          ) : nativeSrc && (playback?.mode === 'file' || playback?.mode === 'direct') ? (
            <ChairmanPlayer
              provider={playback.mode}
              src={nativeSrc}
              onEnded={() => void markEnded()}
              onError={() => setPlayError(true)}
            />
          ) : driveEmbed || youtubeFallbackEmbed ? (
            <div className="aspect-video overflow-hidden rounded-xl bg-tech-navy">
              <iframe
                className="h-full w-full"
                src={driveEmbed ?? youtubeFallbackEmbed ?? ''}
                title="Chairman welcome"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
          ) : q.isPending ? (
            <div className="flex aspect-video items-center justify-center rounded-xl bg-muted">
              <Spinner />
            </div>
          ) : (
            <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl bg-muted text-muted-foreground">
              <Play />
              <p className="text-sm">
                {playback ? 'Unable to play this video.' : 'A personalized video is not available. You can continue.'}
              </p>
            </div>
          )}
          {!canContinue ? (
            <p className="text-center text-sm text-muted-foreground">Watch the full video to continue.</p>
          ) : null}
          <Button variant="success" size="lg" onClick={() => void complete()} disabled={busy || !canContinue}>
            {busy ? <Spinner data-icon="inline-start" /> : null}
            Continue to group selection
          </Button>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
