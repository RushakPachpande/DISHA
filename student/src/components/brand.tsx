import { Spinner } from '@/components/ui/spinner';
import logo from '@/assets/asm-logo.png';
import { cn } from '@/lib/utils';

type BrandMarkProps = {
  subtitle?: string;
  variant?: 'header' | 'hero';
  className?: string;
  inverted?: boolean;
};

export function BrandMark({ subtitle, variant = 'header', className, inverted }: BrandMarkProps) {
  const hero = variant === 'hero';
  return (
    <div
      className={cn(
        'flex min-w-0',
        hero
          ? 'flex-col items-center text-center'
          : 'flex-row items-center gap-2.5 sm:gap-3',
        className,
        // Header layout must stay logo-left / wordmark-right on every breakpoint.
        !hero && 'flex-row items-center text-left',
      )}
    >
      <img
        src={logo}
        alt="Audyogik Shikshan Mandal"
        className={cn(
          'shrink-0 rounded-md object-contain',
          hero
            ? 'h-auto w-auto max-h-32 max-w-64 sm:max-h-36'
            : 'h-12 w-auto max-w-18 sm:h-14 sm:max-w-21 md:h-16 md:max-w-24',
          inverted && 'rounded-lg bg-white p-2 shadow-sm',
        )}
      />
      <div className={cn('min-w-0', hero ? 'mt-2' : 'flex flex-col justify-center leading-none')}>
        <p
          className={cn(
            'font-display font-extrabold tracking-[0.14em] text-balance uppercase',
            hero ? 'text-2xl leading-none' : 'text-lg leading-none sm:text-xl md:text-2xl',
            inverted ? 'text-white' : 'text-brand-green',
          )}
        >
          DISHA
        </p>
        {subtitle ? (
          <p
            className={cn(
              'mt-0.5 text-xs leading-snug sm:text-sm',
              inverted ? 'text-white/70' : 'text-muted-foreground',
            )}
          >
            {subtitle}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function BrandLoading() {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-background p-4">
      <BrandMark />
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner />
        Loading…
      </p>
    </div>
  );
}
