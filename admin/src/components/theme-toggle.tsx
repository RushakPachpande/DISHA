import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export function ThemeToggle({
  className,
  showLabel,
  variant = 'ghost',
}: {
  className?: string;
  showLabel?: boolean;
  variant?: 'ghost' | 'outline';
}) {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  return (
    <Button
      type="button"
      variant={variant}
      size={showLabel ? 'sm' : 'icon'}
      className={cn(showLabel ? 'h-9 gap-2 px-3' : 'size-11 shrink-0', className)}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={toggle}
    >
      {dark ? (
        <Sun className={showLabel ? 'size-4' : 'size-5'} />
      ) : (
        <Moon className={showLabel ? 'size-4' : 'size-5'} />
      )}
      {showLabel ? (dark ? 'Light theme' : 'Dark theme') : null}
    </Button>
  );
}
