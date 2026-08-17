import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme-toggle';
import { cn } from '@/lib/utils';

export function AuthShell({
  children,
  className,
  wide,
  player,
}: {
  children: ReactNode;
  className?: string;
  wide?: boolean;
  player?: boolean;
}) {
  return (
    <div
      className={cn(
        'relative flex min-h-svh flex-col p-3 sm:p-4',
        player ? 'justify-start sm:justify-center' : 'justify-center',
      )}
    >
      <ThemeToggle className="absolute top-3 right-3 z-10" />
      <div
        className={cn(
          'mx-auto w-full enter-up',
          player ? 'max-w-4xl landscape:max-w-5xl' : wide ? 'max-w-2xl' : 'max-w-sm',
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
