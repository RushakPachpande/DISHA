import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Badge({
  className,
  variant = 'default',
  ...props
}: ComponentProps<'span'> & {
  variant?: 'default' | 'secondary' | 'outline' | 'success' | 'warning';
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize',
        variant === 'default' && 'border border-primary/30 bg-primary text-primary-foreground',
        variant === 'secondary' &&
          'border border-brand-green/30 bg-secondary text-secondary-foreground',
        variant === 'outline' && 'border border-border bg-transparent text-foreground',
        variant === 'success' &&
          'border border-brand-green/40 bg-brand-green text-brand-green-foreground',
        variant === 'warning' &&
          'border border-warning/40 bg-warning-muted text-warning-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}
