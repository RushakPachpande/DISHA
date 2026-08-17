import ReactPlayer from 'react-player';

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
  if (youtube) {
    return (
      <div className="overflow-hidden rounded-xl bg-black">
        <ReactPlayer
          src={src}
          controls
          playsInline
          width="100%"
          style={{ width: '100%', height: 'auto', aspectRatio: '16 / 9' }}
          onEnded={onEnded}
          onError={() => onError?.()}
        />
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl bg-black">
      <video
        key={src}
        src={src}
        controls
        playsInline
        preload="metadata"
        className="aspect-video w-full"
        onEnded={onEnded}
        onError={() => onError?.()}
      />
    </div>
  );
}
