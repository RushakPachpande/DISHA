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
          : 'flex-row items-center gap-3 text-left md:flex-col md:items-center md:gap-0 md:text-center',
        className,
      )}
    >
      <img
        src={logo}
        alt="Audyogik Shikshan Mandal"
        className={cn(
          'w-auto shrink-0 rounded-md object-contain',
          large ? 'h-44 sm:h-52' : hero ? 'h-32 sm:h-36' : 'h-18 sm:h-20',
          inverted && 'rounded-lg bg-white p-2 shadow-sm',
        )}
      />
      <div className={cn('min-w-0', hero || large ? 'mt-3' : 'md:mt-2')}>
        <p
          className={cn(
            'font-display font-semibold tracking-tight',
            large ? 'text-2xl sm:text-3xl' : hero ? 'text-lg' : 'text-sm',
            inverted ? 'text-white' : 'text-foreground',
          )}
        >
          Induction Admin
        </p>
        {subtitle ? (
          <p
            className={cn(
              'truncate',
              large ? 'mt-1 text-sm sm:text-base' : 'text-xs sm:text-sm',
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
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-4">
      <BrandMark />
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner /> Loading…
      </p>
    </div>
  );
}
