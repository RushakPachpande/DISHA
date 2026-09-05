import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export type TableAlign = 'start' | 'center' | 'end';

const alignClass: Record<TableAlign, string> = {
  start: 'text-left [&>button]:mx-0 [&>button]:mr-auto [&>div]:justify-start',
  center: 'text-center [&>button]:mx-auto [&>div]:justify-center',
  end: 'text-right [&>button]:mx-0 [&>button]:ml-auto [&>div]:justify-end',
};

const wrapClass = 'max-w-[14rem] sm:max-w-[18rem] break-words whitespace-normal';

export function Table({ className, ...props }: ComponentProps<'table'>) {
  return (
    <div className="w-full overflow-x-auto">
      <table className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  );
}
export function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  return <thead className={cn('border-b', className)} {...props} />;
}
export function TableBody({ className, ...props }: ComponentProps<'tbody'>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}
export function TableFooter({ className, ...props }: ComponentProps<'tfoot'>) {
  return <tfoot className={cn('border-t bg-muted/45 font-medium', className)} {...props} />;
}
export function TableRow({ className, ...props }: ComponentProps<'tr'>) {
  return <tr className={cn('border-b transition-colors hover:bg-muted/50', className)} {...props} />;
}
export function TableHead({
  className,
  align = 'center',
  wrap = false,
  ...props
}: ComponentProps<'th'> & { align?: TableAlign; wrap?: boolean }) {
  return (
    <th
      className={cn(
        'h-10 px-3 align-middle font-medium text-muted-foreground',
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
}: ComponentProps<'td'> & { align?: TableAlign; wrap?: boolean }) {
  return (
    <td className={cn('p-3 align-middle', alignClass[align], wrap && wrapClass, className)} {...props} />
  );
}
