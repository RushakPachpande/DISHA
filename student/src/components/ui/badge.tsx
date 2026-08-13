import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Badge({
  className,
  variant = 'default',
  ...props
}: ComponentProps<'span'> & { variant?: 'default' | 'secondary' | 'outline' | 'success' | 'warning' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
        variant === 'default' && 'bg-primary text-primary-foreground',
        variant === 'secondary' && 'bg-secondary text-secondary-foreground',
        variant === 'outline' && 'border border-border',
        variant === 'success' && 'bg-brand-green text-brand-green-foreground',
        variant === 'warning' && 'bg-warning-muted text-warning-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}
