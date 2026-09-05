import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Span = 1 | 2 | 3 | 4;

type BentoCellProps = ComponentProps<'div'> & {
  colSpan?: Partial<Record<'default' | 'sm' | 'md' | 'lg' | 'xl', Span>>;
  rowSpan?: Partial<Record<'default' | 'sm' | 'md' | 'lg' | 'xl', 1 | 2>>;
};

const colClass: Record<Span, string> = {
  1: 'col-span-1',
  2: 'col-span-2',
  3: 'col-span-3',
  4: 'col-span-4',
};

const rowClass: Record<1 | 2, string> = {
  1: 'row-span-1',
  2: 'row-span-2',
};

function spanClasses(
  span: BentoCellProps['colSpan'] | BentoCellProps['rowSpan'],
  map: Record<number, string>,
) {
  if (!span) return '';
  const parts: string[] = [];
  const bp = { default: '', sm: 'sm:', md: 'md:', lg: 'lg:', xl: 'xl:' } as const;
  for (const key of Object.keys(span) as (keyof typeof span)[]) {
    const value = span[key];
    if (!value) continue;
    const cls = map[value];
    parts.push(`${bp[key]}${cls}`);
  }
  return parts.join(' ');
}

export function BentoGrid({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        // Student layouts are 1–2 columns; avoid lg:grid-cols-4 — it overrides page-level md:grid-cols-2 on desktop.
        'bento-grid stagger-children grid w-full grid-cols-1 gap-4 sm:grid-cols-2',
        className,
      )}
      {...props}
    />
  );
}

export function BentoCell({ className, colSpan, rowSpan, children, ...props }: BentoCellProps) {
  return (
    <div
      className={cn(
        'min-w-0',
        spanClasses(colSpan, colClass),
        spanClasses(rowSpan, rowClass),
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function BentoSection({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-semibold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </div>
  );
}
