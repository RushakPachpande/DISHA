import { useEffect, useState } from 'react';

export type SelectScope = 'none' | 'page' | 'all';

export function useTableSelection({
  pageIds,
  allIds,
  fetchAllIds,
  filterKey,
  pageKey,
  onFetchError,
}: {
  pageIds: string[];
  allIds?: string[];
  fetchAllIds?: () => Promise<string[]>;
  filterKey: unknown;
  pageKey?: unknown;
  onFetchError?: (err: unknown) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [selectScope, setSelectScope] = useState<SelectScope>('none');
  const [selectingAll, setSelectingAll] = useState(false);

  useEffect(() => {
    setSelectedIds(new Set());
    setSelectScope('none');
  }, [filterKey]);

  useEffect(() => {
    setSelectScope((scope) => (scope === 'page' ? 'none' : scope));
  }, [pageKey]);

  const selectedCount = selectedIds.size;
  const hasPageRows = pageIds.length > 0;
  const allPageSelected = hasPageRows && pageIds.every((id) => selectedIds.has(id));
  const somePageSelected = pageIds.some((id) => selectedIds.has(id));
  const canSelectAll = Boolean(fetchAllIds || (allIds && allIds.length > pageIds.length));
  const allMatchingSelected = selectScope === 'all' && selectedCount > 0;
  const headerChecked: boolean | 'indeterminate' =
    selectScope === 'all' || (selectScope === 'page' && !canSelectAll)
      ? true
      : selectedCount > 0
        ? 'indeterminate'
        : false;

  async function cycleHeaderSelect() {
    if (selectScope === 'all' || (selectScope === 'page' && !canSelectAll)) {
      setSelectedIds(new Set());
      setSelectScope('none');
      return;
    }
    if (selectScope === 'page') {
      if (allIds) {
        setSelectedIds(new Set(allIds));
        setSelectScope('all');
        return;
      }
      if (!fetchAllIds) return;
      setSelectingAll(true);
      try {
        const ids = await fetchAllIds();
        setSelectedIds(new Set(ids));
        setSelectScope('all');
      } catch (err) {
        onFetchError?.(err);
      } finally {
        setSelectingAll(false);
      }
      return;
    }
    setSelectedIds(new Set(pageIds));
    setSelectScope('page');
  }

  function toggleOne(id: string, checked: boolean) {
    setSelectScope('none');
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function clear() {
    setSelectedIds(new Set());
    setSelectScope('none');
  }

  return {
    selectedIds,
    selectScope,
    selectingAll,
    selectedCount,
    hasPageRows,
    allPageSelected,
    somePageSelected,
    allMatchingSelected,
    headerChecked,
    canSelectAll,
    cycleHeaderSelect,
    toggleOne,
    clear,
    setSelectedIds,
    setSelectScope,
  };
}

export type TableSelection = ReturnType<typeof useTableSelection>;
