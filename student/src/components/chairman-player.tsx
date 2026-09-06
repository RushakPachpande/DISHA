import { useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';

function extractYouTubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtube.com')) {
      return u.searchParams.get('v');
    }
    if (u.hostname === 'youtu.be') {
      return u.pathname.slice(1) || null;
    }
  } catch {
    /* ignore invalid URLs */
  }
  return null;
}

export function ChairmanPlayer({
  src,
  onEnded,
  onError,
  youtube,
}: {
  src: string;
  onEnded?: () => void;
  onError?: () => void;
  youtube?: boolean;
}) {
  const [ready, setReady] = useState(false);

  if (youtube) {
    const videoId = extractYouTubeId(src);
    if (!videoId) {
      onError?.();
      return null;
    }
    return (
      <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
        {!ready ? (
          <Skeleton className="absolute inset-0 size-full rounded-none bg-muted/40" />
        ) : null}
        <iframe
          key={src}
          src={`https://www.youtube.com/embed/${videoId}?rel=0&playsinline=1`}
          className="h-full w-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          title="Chairman welcome"
          onLoad={() => setReady(true)}
          onError={() => onError?.()}
        />
      </div>
    );
  }

  return (
    <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
      {!ready ? <Skeleton className="absolute inset-0 size-full rounded-none bg-muted/40" /> : null}
      <video
        key={src}
        src={src}
        controls
        playsInline
        preload="auto"
        className="relative z-1 aspect-video w-full"
        onLoadedMetadata={() => setReady(true)}
        onEnded={onEnded}
        onError={() => onError?.()}
      />
    </div>
  );
}
