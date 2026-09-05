import { cn } from '@/lib/utils';

export function StatRing({
  value,
  label,
  size = 'md',
  tone = 'primary',
}: {
  value: number;
  label?: string;
  size?: 'sm' | 'md';
  tone?: 'primary' | 'success' | 'warning';
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const radius = size === 'sm' ? 28 : 36;
  const stroke = size === 'sm' ? 5 : 6;
  const c = 2 * Math.PI * radius;
  const offset = c - (clamped / 100) * c;
  const dim = (radius + stroke) * 2;

  const strokeColor =
    tone === 'success'
      ? 'stroke-brand-green'
      : tone === 'warning'
        ? 'stroke-warning'
        : 'stroke-primary';

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: dim, height: dim }}>
        <svg className="-rotate-90" width={dim} height={dim} viewBox={`0 0 ${dim} ${dim}`}>
          <circle
            cx={dim / 2}
            cy={dim / 2}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            className="stroke-muted"
          />
          <circle
            cx={dim / 2}
            cy={dim / 2}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className={cn(strokeColor, 'transition-[stroke-dashoffset] duration-500 ease-out')}
          />
        </svg>
        <span
          className={cn(
            'font-display absolute inset-0 flex items-center justify-center font-bold tabular-nums text-foreground',
            size === 'sm' ? 'text-sm' : 'text-base',
          )}
        >
          {Math.round(clamped)}%
        </span>
      </div>
      {label ? <span className="text-center text-xs text-muted-foreground">{label}</span> : null}
    </div>
  );
}
