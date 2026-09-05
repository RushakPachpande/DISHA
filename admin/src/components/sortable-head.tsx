import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { TableHead, type TableAlign } from '@/components/ui/table';
import type { SortDir } from '@/lib/sort-records';
import { cn } from '@/lib/utils';

const justifyClass: Record<TableAlign, string> = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
};

export function SortableHead<K extends string>({
  label,
  column,
  sortBy,
  sortDir,
  onSort,
  className,
  align = 'center',
}: {
  label: string;
  column: K;
  sortBy: K | '';
  sortDir: SortDir;
  onSort: (column: K) => void;
  className?: string;
  align?: TableAlign;
}) {
  const active = sortBy === column;
  const ariaLabel = !active
    ? `Sort ${label} ascending`
    : sortDir === 'asc'
      ? `Sort ${label} descending`
      : `Clear ${label} sort`;

  return (
    <TableHead align={align} className={className}>
      <button
        type="button"
        aria-label={ariaLabel}
        className={cn(
          'inline-flex w-full items-center gap-1 font-medium hover:text-foreground',
          justifyClass[align],
        )}
        onClick={() => onSort(column)}
      >
        {label}
        {active ? (
          sortDir === 'asc' ? (
            <ArrowUp className="size-3.5" />
          ) : (
            <ArrowDown className="size-3.5" />
          )
        ) : (
          <ArrowUpDown className="size-3.5 opacity-40" />
        )}
      </button>
    </TableHead>
  );
}
