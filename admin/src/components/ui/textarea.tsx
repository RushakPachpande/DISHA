import * as React from 'react';
import { cn } from '@/lib/utils';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(
  ({ className, ...props }, ref) => (
    <textarea
      className={cn(
        'flex min-h-16 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm outline-none transition-[box-shadow,border-color] duration-150 focus-visible:border-brand-green focus-visible:ring-2 focus-visible:ring-ring/70 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/30',
        className,
      )}
      ref={ref}
      {...props}
    />
  ),
);
Textarea.displayName = 'Textarea';
