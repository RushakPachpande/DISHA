import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export function ThemeToggle({ className, showLabel }: { className?: string; showLabel?: boolean }) {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  return (
    <Button
      type="button"
      variant="ghost"
      size={showLabel ? 'default' : 'icon'}
      className={cn(showLabel ? 'h-10 w-full justify-start gap-3 px-3' : 'size-11 shrink-0', className)}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={toggle}
    >
      {dark ? <Sun className={showLabel ? 'size-4' : 'size-5'} /> : <Moon className={showLabel ? 'size-4' : 'size-5'} />}
      {showLabel ? (dark ? 'Light theme' : 'Dark theme') : null}
    </Button>
  );
}
