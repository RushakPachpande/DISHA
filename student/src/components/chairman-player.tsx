import ReactPlayer from 'react-player';

export function ChairmanPlayer({
  src,
  onEnded,
  onError,
}: {
  src: string;
  onEnded?: () => void;
  onError?: () => void;
}) {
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
