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
          : 'flex-row items-center gap-3 text-left md:flex-col md:items-center md:gap-1 md:text-center',
        className,
      )}
    >
      <img
        src={logo}
        alt="Audyogik Shikshan Mandal"
        className={cn(
          'w-auto shrink-0 rounded-md object-contain',
          hero ? 'h-32 sm:h-36' : 'h-14 sm:h-16',
          inverted && 'rounded-lg bg-white p-2 shadow-sm',
        )}
      />
      <div className={cn('min-w-0', hero ? 'mt-2' : 'flex flex-col justify-center')}>
        <p
          className={cn(
            'font-display font-semibold tracking-tight text-balance leading-tight',
            hero ? 'text-lg' : 'max-w-36 text-base sm:max-w-none sm:text-lg md:max-w-40',
            inverted ? 'text-white' : 'text-foreground',
          )}
        >
          PGDM Induction
        </p>
        {subtitle ? (
          <p className={cn('mt-0.5 text-xs leading-snug sm:text-sm', inverted ? 'text-white/70' : 'text-muted-foreground')}>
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
        <Spinner />
        Loading…
      </p>
    </div>
  );
}
