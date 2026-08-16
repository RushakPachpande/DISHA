import { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize, Minimize, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { loadYoutubeApi, type YoutubePlayer } from '@/lib/youtube-iframe';

export type ChairmanPlayerProvider = 'file' | 'direct' | 'youtube';

type ChromeProps = {
  playing: boolean;
  currentTime: number;
  duration: number;
  fullscreen: boolean;
  disabled?: boolean;
  onToggle: () => void;
  onSeek: (time: number) => void;
  onFullscreen: () => void;
};

function PlayerChrome({
  playing,
  currentTime,
  duration,
  fullscreen,
  disabled,
  onToggle,
  onSeek,
  onFullscreen,
}: ChromeProps) {
  const max = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const value = max > 0 ? Math.min(Math.max(currentTime, 0), max) : 0;

  return (
    <div className="flex items-center gap-2 bg-black/80 px-3 py-2">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-white hover:bg-white/10 hover:text-white"
        aria-label={playing ? 'Pause video' : 'Play video'}
        disabled={disabled}
        onClick={onToggle}
      >
        {playing ? <Pause /> : <Play />}
      </Button>
      <Slider
        className="min-w-0 flex-1"
        min={0}
        max={max || 1}
        step={0.1}
        value={[value]}
        disabled={disabled || max <= 0}
        aria-label="Seek video"
        onValueChange={(next) => {
          const time = next[0];
          if (typeof time === 'number') onSeek(time);
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-white hover:bg-white/10 hover:text-white"
        aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        onClick={onFullscreen}
      >
        {fullscreen ? <Minimize /> : <Maximize />}
      </Button>
    </div>
  );
}

async function toggleContainerFullscreen(host: HTMLElement) {
  try {
    if (!document.fullscreenElement) {
      await host.requestFullscreen();
      try {
        await screen.orientation.lock('landscape');
      } catch {
        /* orientation lock is optional */
      }
      return;
    }
    await document.exitFullscreen();
  } catch {
    /* fullscreen is optional */
  }
}

type WebkitVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
};

function asWebkitVideo(video: HTMLVideoElement | null): WebkitVideo | null {
  return video;
}

function toggleFullscreen(host: HTMLElement) {
  const video = asWebkitVideo(host.querySelector('video'));
  if (video && typeof video.webkitEnterFullscreen === 'function') {
    try {
      if (video.webkitDisplayingFullscreen) {
        video.webkitExitFullscreen?.();
        return;
      }
      if (video.paused) {
        void video.play().then(() => video.webkitEnterFullscreen?.());
        return;
      }
      video.webkitEnterFullscreen();
    } catch {
      /* iOS may reject fullscreen if metadata is not ready */
    }
    return;
  }
  void toggleContainerFullscreen(host);
}

type MediaState = {
  playing: boolean;
  currentTime: number;
  duration: number;
  error: boolean;
  ready: boolean;
  videoWidth?: number;
  videoHeight?: number;
};

function Html5Stage({
  src,
  onEnded,
  onState,
}: {
  src: string;
  onEnded?: () => void;
  onState: (state: MediaState) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;

  function publish(video: HTMLVideoElement, extra?: { error?: boolean }) {
    onState({
      playing: !video.paused && !video.ended,
      currentTime: video.currentTime || 0,
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      error: extra?.error ?? false,
      ready: video.readyState >= 1,
      videoWidth: video.videoWidth || undefined,
      videoHeight: video.videoHeight || undefined,
    });
  }

  return (
    <video
      ref={videoRef}
      className="absolute inset-0 h-full w-full object-contain"
      src={src}
      playsInline
      preload="auto"
      disablePictureInPicture
      controlsList="nodownload nofullscreen noremoteplayback"
      onContextMenu={(event) => event.preventDefault()}
      onLoadedMetadata={(event) => publish(event.currentTarget)}
      onTimeUpdate={(event) => publish(event.currentTarget)}
      onPlay={(event) => publish(event.currentTarget)}
      onPause={(event) => publish(event.currentTarget)}
      onEnded={(event) => {
        publish(event.currentTarget);
        endedRef.current?.();
      }}
      onError={(event) => publish(event.currentTarget, { error: true })}
    />
  );
}

function YoutubeStage({
  videoId,
  onEnded,
  onState,
  commandRef,
}: {
  videoId: string;
  onEnded?: () => void;
  onState: (state: MediaState) => void;
  commandRef: React.MutableRefObject<{
    play: () => void;
    pause: () => void;
    seek: (time: number) => void;
  } | null>;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YoutubePlayer | null>(null);
  const pollRef = useRef<number | null>(null);
  const endedRef = useRef(onEnded);
  const onStateRef = useRef(onState);
  endedRef.current = onEnded;
  onStateRef.current = onState;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;

    function stopPoll() {
      if (pollRef.current != null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
    }

    function sync(player: YoutubePlayer, playing: boolean) {
      onStateRef.current({
        playing,
        currentTime: player.getCurrentTime() || 0,
        duration: player.getDuration() || 0,
        error: false,
        ready: true,
      });
    }

    void loadYoutubeApi()
      .then((YT) => {
        if (cancelled || !hostRef.current) return;
        const player = new YT.Player(hostRef.current, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            controls: 0,
            disablekb: 1,
            fs: 0,
            modestbranding: 1,
            rel: 0,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              playerRef.current = event.target;
              commandRef.current = {
                play: () => event.target.playVideo(),
                pause: () => event.target.pauseVideo(),
                seek: (time) => event.target.seekTo(time, true),
              };
              sync(event.target, false);
            },
            onStateChange: (event) => {
              const playing = event.data === YT.PlayerState.PLAYING;
              if (playing) {
                stopPoll();
                pollRef.current = window.setInterval(() => sync(event.target, true), 250);
              } else {
                stopPoll();
              }
              if (event.data === YT.PlayerState.ENDED) {
                endedRef.current?.();
              }
              sync(event.target, playing);
            },
            onError: () => {
              stopPoll();
              onStateRef.current({
                playing: false,
                currentTime: 0,
                duration: 0,
                error: true,
                ready: true,
              });
            },
          },
        });
        playerRef.current = player;
      })
      .catch(() => {
        if (cancelled) return;
        onStateRef.current({
          playing: false,
          currentTime: 0,
          duration: 0,
          error: true,
          ready: true,
        });
      });

    return () => {
      cancelled = true;
      stopPoll();
      commandRef.current = null;
      try {
        playerRef.current?.destroy();
      } catch {
        /* player may already be gone */
      }
      playerRef.current = null;
    };
  }, [commandRef, videoId]);

  return (
    <div className="absolute inset-0 [&_iframe]:h-full [&_iframe]:w-full [&_iframe]:border-0">
      <div ref={hostRef} className="h-full w-full" />
    </div>
  );
}

export function ChairmanPlayer({
  src,
  videoId,
  provider,
  onEnded,
  onError,
}: {
  src?: string;
  videoId?: string;
  provider: ChairmanPlayerProvider;
  onEnded?: () => void;
  onError?: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const youtubeCommands = useRef<{ play: () => void; pause: () => void; seek: (time: number) => void } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  const [aspect, setAspect] = useState<{ w: number; h: number } | null>(null);

  const applyState = useCallback((state: MediaState) => {
    setPlaying(state.playing);
    setCurrentTime(state.currentTime);
    setDuration(state.duration);
    setError(state.error);
    setReady(state.ready);
    if (state.videoWidth && state.videoHeight) {
      setAspect({ w: state.videoWidth, h: state.videoHeight });
    }
  }, []);

  useEffect(() => {
    setAspect(null);
    setReady(false);
    setError(false);
  }, [src, videoId]);

  useEffect(() => {
    if (error) onError?.();
  }, [error, onError]);

  useEffect(() => {
    const host = wrapRef.current;
    function syncFullscreen() {
      const video = asWebkitVideo(host?.querySelector('video') ?? null);
      setFullscreen(
        Boolean(video?.webkitDisplayingFullscreen) || document.fullscreenElement === host,
      );
    }
    document.addEventListener('fullscreenchange', syncFullscreen);
    const video = host?.querySelector('video');
    video?.addEventListener('webkitbeginfullscreen', syncFullscreen);
    video?.addEventListener('webkitendfullscreen', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      video?.removeEventListener('webkitbeginfullscreen', syncFullscreen);
      video?.removeEventListener('webkitendfullscreen', syncFullscreen);
    };
  }, [src]);

  function togglePlay() {
    if (provider === 'youtube') {
      if (playing) youtubeCommands.current?.pause();
      else youtubeCommands.current?.play();
      return;
    }
    const video = wrapRef.current?.querySelector('video');
    if (!video) return;
    if (video.paused) void video.play();
    else video.pause();
  }

  function seek(time: number) {
    if (provider === 'youtube') {
      youtubeCommands.current?.seek(time);
      setCurrentTime(time);
      return;
    }
    const video = wrapRef.current?.querySelector('video');
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    video.currentTime = time;
    setCurrentTime(time);
  }

  const html5 = provider === 'file' || provider === 'direct';
  const aspectW = aspect?.w ?? 16;
  const aspectH = aspect?.h ?? 9;
  const portrait = aspectH > aspectW;

  return (
    <div
      ref={wrapRef}
      className={cn(
        'relative flex flex-col overflow-hidden bg-black',
        fullscreen
          ? 'h-full w-full rounded-none'
          : cn(
              'mx-auto rounded-xl',
              portrait
                ? 'h-[min(70dvh,560px)] w-auto max-w-full'
                : 'w-full max-h-[min(70dvh,560px)]',
            ),
      )}
      style={fullscreen ? undefined : { aspectRatio: `${aspectW} / ${aspectH}` }}
    >
      <div className="relative min-h-0 flex-1">
        {html5 && src ? (
          <Html5Stage src={src} onEnded={onEnded} onState={applyState} />
        ) : null}
        {provider === 'youtube' && videoId ? (
          <YoutubeStage videoId={videoId} onEnded={onEnded} onState={applyState} commandRef={youtubeCommands} />
        ) : null}
        {!ready && !error ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <Spinner />
          </div>
        ) : null}
        {error ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black px-4 text-center text-sm text-white/80">
            Unable to play this video.
          </div>
        ) : null}
      </div>
      <PlayerChrome
        playing={playing}
        currentTime={currentTime}
        duration={duration}
        fullscreen={fullscreen}
        disabled={error || (!html5 && !videoId)}
        onToggle={togglePlay}
        onSeek={seek}
        onFullscreen={() => {
          if (wrapRef.current) toggleFullscreen(wrapRef.current);
        }}
      />
    </div>
  );
}
