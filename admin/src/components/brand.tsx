import logo from '@/assets/asm-logo.png';

type BrandMarkProps = {
  subtitle?: string;
  variant?: 'header' | 'hero';
};

export function BrandMark({ subtitle, variant = 'header' }: BrandMarkProps) {
  if (variant === 'hero') {
    return (
      <div className="flex flex-col items-center text-center">
        <img
          src={logo}
          alt="Audyogik Shikshan Mandal"
          className="h-24 w-auto shrink-0 rounded-md object-contain ring-1 ring-border sm:h-28"
        />
        <p className="mt-3 text-base font-semibold">Induction Admin</p>
        {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <img
        src={logo}
        alt="Audyogik Shikshan Mandal"
        className="h-11 w-auto shrink-0 rounded-md object-contain ring-1 ring-border sm:h-12"
      />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">Induction Admin</p>
        {subtitle ? <p className="truncate text-xs text-muted-foreground">{subtitle}</p> : null}
      </div>
    </div>
  );
}

export function BrandLoading() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-4">
      <BrandMark />
      <p className="text-sm text-muted-foreground">Loading…</p>
    </div>
  );
}
