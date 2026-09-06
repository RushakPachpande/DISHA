import type { ReactNode } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { cn } from '@/lib/utils';

const accentTone = {
  success: {
    bar: 'bg-brand-green',
    icon: 'bg-brand-green/12 text-brand-green ring-brand-green/20',
  },
  warning: {
    bar: 'bg-warning',
    icon: 'bg-warning/15 text-warning-muted-foreground ring-warning/25',
  },
  muted: {
    bar: 'bg-primary/55',
    icon: 'bg-primary/10 text-primary ring-primary/15',
  },
} as const;

export function ActionCardStat({
  label,
  value,
  icon,
  className,
}: {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-lg border border-border/60 bg-muted/25 px-3 py-2.5',
        className,
      )}
    >
      <div className="flex items-center gap-1.5 text-muted-foreground">
        {icon ? <span className="[&_svg]:size-3.5">{icon}</span> : null}
        <p className="text-[11px] font-semibold tracking-[0.06em] uppercase">{label}</p>
      </div>
      <p className="mt-1 text-sm leading-snug font-semibold text-foreground wrap-break-word">
        {value}
      </p>
    </div>
  );
}

export function ActionCard({
  icon,
  title,
  description,
  badge,
  children,
  footer,
  className,
  accent = 'muted',
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  badge?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  accent?: keyof typeof accentTone;
}) {
  const tone = accentTone[accent];

  return (
    <Card
      className={cn(
        'lift-card hover-glow relative flex h-full flex-col overflow-hidden border-border/70 bg-card shadow-card',
        className,
      )}
    >
      <div className={cn('absolute inset-x-0 top-0 h-1', tone.bar)} aria-hidden />
      <CardHeader className="flex flex-row items-start gap-3 pt-5 pb-3">
        <span
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-xl ring-1 [&_svg]:size-5',
            tone.icon,
          )}
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <CardTitle className="min-w-0 flex-1 font-display text-base leading-snug font-semibold tracking-tight sm:text-lg">
              {title}
            </CardTitle>
            {badge ? <div className="shrink-0 pt-0.5">{badge}</div> : null}
          </div>
          {description ? (
            <CardDescription className="text-sm leading-relaxed">{description}</CardDescription>
          ) : null}
        </div>
      </CardHeader>
      {children ? (
        <CardContent className="flex flex-1 flex-col gap-3 pt-0 pb-4">{children}</CardContent>
      ) : null}
      {footer ? (
        <CardFooter className="mt-auto flex w-full items-center justify-stretch border-t border-border/60 bg-muted/15 px-4 py-3 [&_button]:w-full sm:[&_button]:w-auto">
          {footer}
        </CardFooter>
      ) : null}
    </Card>
  );
}
