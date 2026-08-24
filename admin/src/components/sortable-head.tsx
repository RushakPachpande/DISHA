import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { TableHead } from '@/components/ui/table';
import type { SortDir } from '@/lib/sort-records';

export function SortableHead<K extends string>({
  label,
  column,
  sortBy,
  sortDir,
  onSort,
  className,
}: {
  label: string;
  column: K;
  sortBy: K | '';
  sortDir: SortDir;
  onSort: (column: K) => void;
  className?: string;
}) {
  const active = sortBy === column;
  return (
    <TableHead className={className}>
      <button
        type="button"
        className="inline-flex w-full items-center justify-center gap-1 font-medium hover:text-foreground"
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
