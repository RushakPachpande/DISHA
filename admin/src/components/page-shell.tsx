import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function PageShell({
  children,
  className,
  stripe = true,
}: {
  children: ReactNode;
  className?: string;
  stripe?: boolean;
}) {
  return (
    <div className={cn('enter-up flex min-w-0 max-w-full flex-col gap-4', className)}>
      {stripe ? <div className="h-1 w-16 rounded-full bg-gradient-brand" aria-hidden /> : null}
      {children}
    </div>
  );
}
