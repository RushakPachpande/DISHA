import { cn } from '@/lib/utils';

export function MetricTrend({
  values,
  className,
  tone = 'primary',
}: {
  values: number[];
  className?: string;
  tone?: 'primary' | 'success' | 'muted';
}) {
  if (values.length === 0) return null;
  const max = Math.max(...values, 1);

  const barColor =
    tone === 'success'
      ? 'bg-brand-green'
      : tone === 'muted'
        ? 'bg-muted-foreground/40'
        : 'bg-primary';

  return (
    <div className={cn('flex h-8 items-end gap-0.5', className)} aria-hidden>
      {values.map((v, i) => (
        <div
          key={i}
          className={cn('w-1.5 min-h-[4px] rounded-sm transition-all duration-300', barColor)}
          style={{ height: `${Math.max(12, (v / max) * 100)}%` }}
        />
      ))}
    </div>
  );
}
