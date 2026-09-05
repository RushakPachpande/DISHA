import type { LucideIcon } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export type KpiTrend = {
  delta: number;
  direction: 'up' | 'down' | 'flat';
  suffix?: string;
};

export function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  trend,
  invertTrend,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  tone: string;
  trend?: KpiTrend | null;
  invertTrend?: boolean;
}) {
  return (
    <Card className="lift-card hover-glow">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="min-w-0 truncate text-sm font-medium text-muted-foreground">
          {label}
        </CardTitle>
        <span
          className={cn(
            'flex size-9 items-center justify-center rounded-full bg-gradient-to-br shadow-sm',
            tone,
          )}
        >
          <Icon className="size-4" />
        </span>
      </CardHeader>
      <CardContent>
        <p className="font-display text-2xl font-bold">{value}</p>
        {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
        {trend && trend.direction !== 'flat' ? (
          <p
            className={cn(
              'mt-1 text-xs font-medium',
              invertTrend
                ? trend.direction === 'up'
                  ? 'text-destructive'
                  : 'text-brand-green'
                : trend.direction === 'up'
                  ? 'text-brand-green'
                  : 'text-destructive',
            )}
          >
            {trend.direction === 'up' ? '↑' : '↓'} {formatDelta(trend.delta)}
            {trend.suffix ?? ''} from previous period
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function formatDelta(delta: number) {
  const abs = Math.abs(delta);
  return Number.isInteger(abs) ? String(abs) : abs.toFixed(1);
}
