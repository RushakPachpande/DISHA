import { useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { cn } from '@/lib/utils';

async function enterLandscapeFullscreen(host: HTMLElement, video: HTMLVideoElement) {
  try {
    if (!document.fullscreenElement) {
      if (host.requestFullscreen) {
        await host.requestFullscreen();
      } else {
        const webkitVideo = video as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
        webkitVideo.webkitEnterFullscreen?.();
      }
    }
  } catch {
    try {
      await video.requestFullscreen();
    } catch {
      /* play in-page if fullscreen is blocked */
    }
  }
  try {
    await screen.orientation.lock('landscape');
  } catch {
    /* orientation lock is optional */
  }
}

export function ChairmanPlayer({ src, onEnded }: { src: string; onEnded: () => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  async function toggle() {
    const video = videoRef.current;
    const host = wrapRef.current;
    if (!video || !host) return;
    if (video.paused) {
      await enterLandscapeFullscreen(host, video);
      try {
        await video.play();
      } catch {
        /* autoplay/fullscreen may still require another tap */
      }
      return;
    }
    video.pause();
  }

  return (
    <div
      ref={wrapRef}
      className="relative aspect-video overflow-hidden rounded-xl bg-black"
    >
      <video
        ref={videoRef}
        className="h-full w-full object-contain"
        src={src}
        playsInline
        preload="auto"
        disablePictureInPicture
        controlsList="nodownload nofullscreen noremoteplayback"
        onContextMenu={(event) => event.preventDefault()}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          if (document.fullscreenElement) void document.exitFullscreen();
          onEnded();
        }}
      />
      <button
        type="button"
        className="absolute inset-0 flex items-center justify-center"
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => void toggle()}
      >
        <span
          className={cn(
            'rounded-full bg-black/55 p-4 text-white shadow-lg transition-opacity',
            playing ? 'opacity-0 hover:opacity-100' : 'opacity-100',
          )}
        >
          {playing ? <Pause className="size-10" /> : <Play className="size-10" />}
        </span>
      </button>
    </div>
  );
}
