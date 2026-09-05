import { lazy, Suspense, useEffect, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';

const ReactPlayer = lazy(() => import('react-player'));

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
  useEffect(() => setReady(false), [src, youtube]);

  if (youtube) {
    return (
      <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
        {!ready ? (
          <Skeleton className="absolute inset-0 size-full rounded-none bg-muted/40" />
        ) : null}
        <Suspense
          fallback={<Skeleton className="absolute inset-0 size-full rounded-none bg-muted/40" />}
        >
          <ReactPlayer
            src={src}
            controls
            playsInline
            width="100%"
            height="100%"
            config={{ youtube: { rel: 0 } }}
            style={{ width: '100%', height: '100%', aspectRatio: '16 / 9' }}
            onReady={() => setReady(true)}
            onEnded={onEnded}
            onError={() => onError?.()}
          />
        </Suspense>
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
