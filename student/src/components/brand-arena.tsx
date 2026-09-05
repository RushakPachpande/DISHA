import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const ICON_WRAP = [
  'bg-primary/12 text-primary',
  'bg-brand-green/12 text-brand-green',
  'bg-primary/12 text-primary',
] as const;

export function BrandIconRow({
  icons,
  size = 'md',
}: {
  icons: readonly [LucideIcon, LucideIcon, LucideIcon];
  size?: 'sm' | 'md';
}) {
  const box = size === 'sm' ? 'size-9' : 'size-11';
  const glyph = size === 'sm' ? 'size-4' : 'size-5';
  return (
    <div className="flex items-center gap-2">
      {icons.map((Icon, index) => (
        <span
          key={index}
          className={cn(
            'flex items-center justify-center rounded-full shadow-xs',
            box,
            ICON_WRAP[index],
          )}
        >
          <Icon className={glyph} />
        </span>
      ))}
    </div>
  );
}

export function BrandBanner({
  kicker,
  title,
  icons,
}: {
  kicker: string;
  title: string;
  icons: readonly [LucideIcon, LucideIcon, LucideIcon];
}) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-primary/15 bg-linear-to-r from-primary/8 via-card to-brand-green/8 px-4 py-3 shadow-xs">
      <div className="relative flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.65rem] font-bold tracking-[0.2em] text-primary uppercase">
            {kicker}
          </p>
          <p className="font-display text-sm font-bold sm:text-base">{title}</p>
        </div>
        <BrandIconRow icons={icons} size="sm" />
      </div>
    </div>
  );
}

export function BrandEmptyState({
  kicker,
  title,
  description,
  icons,
  children,
}: {
  kicker: string;
  title: string;
  description: string;
  icons: readonly [LucideIcon, LucideIcon, LucideIcon];
  children?: ReactNode;
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-primary/15 bg-linear-to-br from-primary/8 via-card to-brand-green/8 px-5 py-10 text-center shadow-xs">
      <div className="mx-auto flex max-w-md flex-col items-center gap-4">
        <BrandIconRow icons={icons} />
        <p className="text-xs font-bold tracking-[0.2em] text-primary uppercase">{kicker}</p>
        <h2 className="font-display text-2xl font-extrabold tracking-tight">{title}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
        {children}
      </div>
    </div>
  );
}
