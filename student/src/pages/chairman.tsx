import { useRef, useState, type ReactNode } from 'react';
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
import { api, ApiError, assetUrl } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { isStudentUser } from '@/lib/types';

type Playback = {
  mode: 'file' | 'embed' | 'direct';
  url: string;
  provider: 'file' | 'youtube' | 'gdrive' | 'onedrive' | 'direct';
  videoId?: string;
};

function mediaSrcWithToken(url: string, token: string) {
  const resolved = assetUrl(url) ?? url;
  const sep = resolved.includes('?') ? '&' : '?';
  return `${resolved}${sep}access_token=${encodeURIComponent(token)}`;
}

function embedOpenUrl(playback: Playback): string {
  if (playback.provider === 'gdrive') {
    return playback.url.replace(/\/preview(?:[/?#].*)?$/i, '/view');
  }
  if (playback.provider === 'onedrive') {
    try {
      const next = new URL(playback.url);
      if (next.hostname.replace(/^www\./, '').endsWith('sharepoint.com')) {
        next.searchParams.set('action', 'view');
        return next.toString();
      }
      if (next.pathname.includes('/embed')) {
        next.pathname = next.pathname.replace(/\/embed\/?$/, '/') || '/';
        return next.toString();
      }
    } catch {
      /* keep embed url */
    }
  }
  return playback.url;
}

function EmbedShell({ playback }: { playback: Playback }) {
  const openUrl = embedOpenUrl(playback);

  return (
    <div className="flex flex-col gap-2">
      <div className="h-[min(72dvh,640px)] w-full rounded-xl bg-black landscape:max-md:h-[min(85dvh,100svh)] md:aspect-video md:h-auto">
        <iframe
          className="h-full w-full rounded-xl border-0"
          src={playback.url}
          title="Chairman welcome"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      <a
        href={openUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-center text-sm text-primary underline-offset-4 hover:underline"
      >
        Open video
      </a>
    </div>
  );
}

type ChairmanVideoResponse = {
  enabled: boolean;
  viewed: boolean;
  playbackEnded: boolean;
  filename: string | null;
  playback: Playback | null;
  mediaToken: string | null;
};

function nativeSrcFor(
  playback: Playback | null,
  mediaToken: string | null,
  sessionToken: string | null,
): string | null {
  if (!playback) return null;
  if (playback.mode === 'file') {
    const token = mediaToken || sessionToken;
    if (!token) return null;
    return mediaSrcWithToken(playback.url, token);
  }
  if (playback.mode === 'direct') return playback.url;
  return null;
}

export function ChairmanPage() {
  const { user, refreshMe, token } = useAuth();
  const student = isStudentUser(user) ? user : null;
  const navigate = useNavigate();
  const [playError, setPlayError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localEnded, setLocalEnded] = useState(false);
  const [playerKey, setPlayerKey] = useState(0);
  const markingEnded = useRef(false);
  const q = useQuery({
    queryKey: ['chairman'],
    queryFn: () => api<ChairmanVideoResponse>('/api/students/me/chairman-video'),
  });

  const playback = q.data?.playback ?? null;
  const nativeSrc = nativeSrcFor(playback, q.data?.mediaToken ?? null, token);
  const youtubeId = playback?.provider === 'youtube' ? playback.videoId : undefined;
  const isEmbed =
    playback?.provider === 'gdrive' ||
    playback?.provider === 'onedrive' ||
    (playback?.provider === 'youtube' && !youtubeId);
  const isHtml5 = playback?.mode === 'file' || playback?.mode === 'direct';
  const watched = Boolean(q.data?.playbackEnded) || localEnded;
  const canContinue = q.isPending ? false : Boolean(playback) && (isHtml5 ? watched : true);

  function retryPlayback() {
    setPlayError(false);
    setPlayerKey((key) => key + 1);
    void q.refetch();
  }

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

  const playerSrc = youtubeId
    ? `https://www.youtube.com/watch?v=${youtubeId}`
    : isHtml5
      ? nativeSrc
      : null;

  let stage: ReactNode;
  if (playError && playerSrc) {
    stage = (
      <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-xl bg-muted px-4 text-center text-muted-foreground">
        <Play />
        <p className="text-sm">The video could not start. Check your connection and try again.</p>
        <Button type="button" variant="outline" onClick={retryPlayback}>
          Retry
        </Button>
      </div>
    );
  } else if (playerSrc) {
    stage = (
      <ChairmanPlayer
        key={playerKey}
        src={playerSrc}
        youtube={Boolean(youtubeId)}
        onEnded={isHtml5 ? () => void markEnded() : undefined}
        onError={() => setPlayError(true)}
      />
    );
  } else if (isEmbed && playback) {
    stage = <EmbedShell playback={playback} />;
  } else if (q.isPending) {
    stage = (
      <div className="flex aspect-video items-center justify-center rounded-xl bg-muted">
        <Spinner />
      </div>
    );
  } else {
    stage = (
      <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl bg-muted text-muted-foreground">
        <Play />
        <p className="text-sm">
          {playback
            ? 'Unable to play this video.'
            : 'A welcome video is not available yet. Please wait and try again.'}
        </p>
      </div>
    );
  }

  return (
    <AuthShell player>
      <BrandMark className="md:hidden" subtitle="A welcome from the Chairman" />
      <BrandMark
        className="hidden md:block"
        variant="hero"
        subtitle="A welcome from the Chairman"
      />
      <Card className="mt-4 md:mt-6">
        <CardHeader>
          <CardTitle className="font-display text-2xl">
            Welcome, {student?.fullName ?? 'student'}
          </CardTitle>
          <CardDescription>Welcome to the DISHA Program.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {stage}
          {!canContinue ? (
            <p className="text-center text-sm text-muted-foreground">
              Watch the full video to continue.
            </p>
          ) : null}
          <Button
            variant="success"
            size="lg"
            onClick={() => void complete()}
            disabled={busy || !canContinue}
          >
            {busy ? <Spinner data-icon="inline-start" /> : null}
            Continue to group selection
          </Button>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
