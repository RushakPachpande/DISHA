import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function PageHeader({
  title,
  description,
  kicker,
  note,
  className,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  kicker?: string;
  note?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <header
      className={cn(
        'page-masthead relative overflow-hidden rounded-xl border border-primary/15 shadow-card',
        className,
      )}
    >
      <div
        className="pointer-events-none absolute inset-y-0 left-0 z-1 w-1 bg-linear-to-b from-brand-green via-primary to-brand-green/70"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -top-16 -right-10 size-40 rounded-full bg-primary/10 blur-3xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-20 -left-8 size-36 rounded-full bg-brand-green/10 blur-3xl"
        aria-hidden
      />

      <div className="relative z-1 flex flex-col gap-1.5 px-4 py-4 pl-5 sm:px-5 sm:py-5 sm:pl-6">
        {kicker ? (
          <p className="font-display text-[0.7rem] font-extrabold tracking-[0.18em] text-brand-green uppercase">
            {kicker}
          </p>
        ) : null}
        <h1 className="font-display text-[1.65rem] leading-none font-extrabold tracking-tight text-foreground sm:text-3xl">
          {title}
        </h1>
        {description ? (
          <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[0.9375rem]">
            {description}
          </p>
        ) : null}
        {note ? (
          <p className="mt-1 max-w-xl border-t border-border/70 pt-2.5 text-xs leading-relaxed text-muted-foreground">
            {note}
          </p>
        ) : null}
        {children ? <div className="mt-1">{children}</div> : null}
      </div>
    </header>
  );
}

export function PageShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('enter-up flex w-full min-w-0 flex-col gap-5', className)}>{children}</div>
  );
}
