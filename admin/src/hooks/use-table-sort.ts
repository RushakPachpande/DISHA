import { useCallback, useState } from 'react';
import type { SortDir } from '@/lib/sort-records';

export function useTableSort<K extends string>(initial: K | '' = '') {
  const [sortBy, setSortBy] = useState<K | ''>(initial);
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const onSort = useCallback(
    (column: K) => {
      if (sortBy === column) {
        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortBy(column);
        setSortDir('asc');
      }
    },
    [sortBy],
  );

  const setSort = useCallback((column: K | '', dir: SortDir = 'asc') => {
    setSortBy(column);
    setSortDir(dir);
  }, []);

  return { sortBy, sortDir, onSort, setSort };
}
