import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Alert({
  className,
  variant = 'default',
  ...props
}: ComponentProps<'div'> & { variant?: 'default' | 'warning' | 'destructive' }) {
  return (
    <div
      role="alert"
      className={cn(
        'flex gap-2 rounded-lg border px-3 py-2.5 text-sm',
        variant === 'default' && 'border-primary/25 bg-primary/5 text-foreground',
        variant === 'warning' && 'border-warning/30 bg-warning-muted text-warning-muted-foreground',
        variant === 'destructive' && 'border-destructive/30 bg-destructive/10 text-destructive',
        className,
      )}
      {...props}
    />
  );
}

export function AlertTitle({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('font-medium', className)} {...props} />;
}

export function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('text-sm', className)} {...props} />;
}
