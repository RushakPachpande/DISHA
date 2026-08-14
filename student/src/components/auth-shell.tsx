import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme-toggle';
import { cn } from '@/lib/utils';

export function AuthShell({
  children,
  className,
  wide,
}: {
  children: ReactNode;
  className?: string;
  wide?: boolean;
}) {
  return (
    <div className="relative flex min-h-svh flex-col justify-center p-4">
      <ThemeToggle className="absolute top-3 right-3" />
      <div className={cn('mx-auto w-full enter-up', wide ? 'max-w-2xl' : 'max-w-sm', className)}>
        {children}
      </div>
    </div>
  );
}
