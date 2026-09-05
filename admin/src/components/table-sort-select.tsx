import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { SortDir } from '@/lib/sort-records';

export function TableSortSelect<K extends string>({
  sortBy,
  sortDir,
  onSort,
  onSetSort,
  onClear,
  options,
  defaultLabel = 'Default',
  className = 'sm:w-44 md:hidden',
}: {
  sortBy: K | '';
  sortDir: SortDir;
  onSort: (column: K) => void;
  onSetSort?: (column: K | '', dir?: SortDir) => void;
  onClear?: () => void;
  options: { value: K; label: string }[];
  defaultLabel?: string;
  className?: string;
}) {
  return (
    <Select
      value={sortBy ? `${sortBy}:${sortDir}` : 'default'}
      onValueChange={(value) => {
        if (value === 'default') {
          if (onSetSort) onSetSort('');
          else onClear?.();
          return;
        }
        const [column, direction] = value.split(':') as [K, SortDir];
        if (onSetSort) onSetSort(column, direction);
        else onSort(column);
      }}
    >
      <SelectTrigger className={className}>
        <SelectValue placeholder="Sort" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectItem value="default">Clear sort · {defaultLabel}</SelectItem>
          {options.flatMap((opt) => [
            <SelectItem key={`${opt.value}:asc`} value={`${opt.value}:asc`}>
              {opt.label} · ascending
            </SelectItem>,
            <SelectItem key={`${opt.value}:desc`} value={`${opt.value}:desc`}>
              {opt.label} · descending
            </SelectItem>,
          ])}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
