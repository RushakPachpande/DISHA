import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { SortDir } from '@/lib/sort-records';

export function TableSortSelect<K extends string>({
  sortBy,
  sortDir,
  onSort,
  onClear,
  options,
  defaultLabel = 'Default',
  className = 'sm:w-44 md:hidden',
}: {
  sortBy: K | '';
  sortDir: SortDir;
  onSort: (column: K) => void;
  onClear?: () => void;
  options: { value: K; label: string }[];
  defaultLabel?: string;
  className?: string;
}) {
  return (
    <Select
      value={sortBy || 'default'}
      onValueChange={(value) => {
        if (value === 'default') {
          onClear?.();
          return;
        }
        onSort(value as K);
      }}
    >
      <SelectTrigger className={className}>
        <SelectValue placeholder="Sort" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectItem value="default">{defaultLabel}</SelectItem>
          {options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
              {sortBy === opt.value ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
