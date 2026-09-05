import { Spinner } from '@/components/ui/spinner';
import logo from '@/assets/asm-logo.png';
import { cn } from '@/lib/utils';

type BrandMarkProps = {
  subtitle?: string;
  variant?: 'header' | 'hero';
  className?: string;
  inverted?: boolean;
  /** Larger mark for login brand panels */
  size?: 'default' | 'lg';
};

export function BrandMark({
  subtitle,
  variant = 'header',
  className,
  inverted,
  size = 'default',
}: BrandMarkProps) {
  const hero = variant === 'hero';
  const large = size === 'lg';
  return (
    <div
      className={cn(
        'flex min-w-0',
        hero
          ? 'flex-col items-center text-center'
          : 'flex-row items-center gap-3 text-left md:flex-col md:items-center md:gap-1 md:text-center',
        className,
      )}
    >
      <img
        src={logo}
        alt="Audyogik Shikshan Mandal"
        className={cn(
          'h-auto w-auto max-w-full shrink-0 rounded-md object-contain',
          large
            ? 'max-h-44 sm:max-h-52 sm:max-w-80'
            : hero
              ? 'max-h-32 max-w-64 sm:max-h-36'
              : 'max-h-14 max-w-40 sm:max-h-16',
          inverted && 'rounded-lg bg-white p-2 shadow-sm',
        )}
      />
      <div className={cn('min-w-0', hero || large ? 'mt-3' : 'flex flex-col justify-center')}>
        <p
          className={cn(
            'font-display font-semibold tracking-tight text-balance leading-tight',
            large
              ? 'text-2xl sm:text-3xl'
              : hero
                ? 'text-lg'
                : 'max-w-36 text-base sm:max-w-none sm:text-lg md:max-w-40',
            inverted ? 'text-white' : 'text-foreground',
          )}
        >
          DISHA Admin
        </p>
        {subtitle ? (
          <p
            className={cn(
              'mt-0.5 leading-snug',
              large ? 'text-sm sm:text-base' : 'text-xs sm:text-sm',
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
        <Spinner /> Loading…
      </p>
    </div>
  );
}
