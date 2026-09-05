import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export type TableAlign = 'start' | 'center' | 'end';

const alignClass: Record<TableAlign, string> = {
  start: 'text-left [&>button]:mx-0 [&>button]:mr-auto [&>div]:justify-start',
  center: 'text-center [&>button]:mx-auto [&>div]:justify-center',
  end: 'text-right [&>button]:mx-0 [&>button]:ml-auto [&>div]:justify-end',
};

const wrapClass = 'max-w-[14rem] sm:max-w-[18rem] break-words whitespace-normal';

const mobileDividerClass =
  'max-md:[&_th+th]:border-l max-md:[&_td+td]:border-l max-md:[&_th+th]:border-border max-md:[&_td+td]:border-border';

function stickyWrapperClass(stickyFirst: boolean | number | undefined) {
  const count = stickyFirst === true ? 1 : typeof stickyFirst === 'number' ? stickyFirst : 0;
  if (count >= 2) return 'table-sticky-2';
  if (count === 1) return 'table-sticky-1';
  return undefined;
}

export function Table({
  className,
  containerClassName,
  minWidth,
  stickyFirst,
  ...props
}: ComponentProps<'table'> & {
  containerClassName?: string;
  minWidth?: string;
  stickyFirst?: boolean | number;
}) {
  return (
    <div
      className={cn(
        'w-full max-w-full overflow-x-auto overflow-y-hidden bg-card [-webkit-overflow-scrolling:touch]',
        stickyWrapperClass(stickyFirst),
        containerClassName,
      )}
    >
      <table
        className={cn('w-full caption-bottom text-sm', mobileDividerClass, minWidth, className)}
        {...props}
      />
    </div>
  );
}

export function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  return <thead className={cn('border-b bg-muted/35', className)} {...props} />;
}

export function TableBody({ className, ...props }: ComponentProps<'tbody'>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

export function TableFooter({ className, ...props }: ComponentProps<'tfoot'>) {
  return <tfoot className={cn('border-t bg-muted/45 font-medium', className)} {...props} />;
}

export function TableRow({ className, ...props }: ComponentProps<'tr'>) {
  return (
    <tr className={cn('border-b transition-colors hover:bg-muted/50', className)} {...props} />
  );
}

export function TableHead({
  className,
  align = 'center',
  wrap = false,
  ...props
}: Omit<ComponentProps<'th'>, 'align'> & { align?: TableAlign; wrap?: boolean }) {
  return (
    <th
      className={cn(
        'h-10 px-3 align-middle font-medium text-muted-foreground max-md:h-9 max-md:px-2.5 max-md:py-2.5',
        alignClass[align],
        wrap && wrapClass,
        className,
      )}
      {...props}
    />
  );
}

export function TableCell({
  className,
  align = 'center',
  wrap = false,
  ...props
}: Omit<ComponentProps<'td'>, 'align'> & { align?: TableAlign; wrap?: boolean }) {
  return (
    <td
      className={cn(
        'p-3 align-middle max-md:px-2.5 max-md:py-2.5',
        alignClass[align],
        wrap && wrapClass,
        className,
      )}
      {...props}
    />
  );
}
