import { useCallback, useState } from 'react';

export interface ColumnOption {
  id: string;
  label: string;
  locked?: boolean;
}

function readStoredIds(key: string): string[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.some((id) => typeof id !== 'string')) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function resolveColumnIds(
  columns: ColumnOption[],
  defaultVisible: string[],
  selected: string[] | null,
): Set<string> {
  const allowed = new Set(columns.map((column) => column.id));
  const next = new Set(columns.filter((column) => column.locked).map((column) => column.id));
  for (const id of selected ?? defaultVisible) {
    if (allowed.has(id)) next.add(id);
  }
  return next;
}

export function useColumnConfig(
  storageKey: string,
  columns: ColumnOption[],
  defaultVisible: string[],
) {
  const [visible, setVisibleState] = useState(() =>
    resolveColumnIds(
      columns,
      defaultVisible,
      typeof window === 'undefined' ? null : readStoredIds(storageKey),
    ),
  );

  const setVisible = useCallback(
    (ids: Set<string>) => {
      const next = resolveColumnIds(columns, defaultVisible, [...ids]);
      setVisibleState(next);
      localStorage.setItem(storageKey, JSON.stringify([...next]));
    },
    [columns, defaultVisible, storageKey],
  );

  const reset = useCallback(() => {
    setVisible(new Set(defaultVisible));
  }, [defaultVisible, setVisible]);

  const isVisible = useCallback((id: string) => visible.has(id), [visible]);

  return { visible, setVisible, reset, isVisible };
}
