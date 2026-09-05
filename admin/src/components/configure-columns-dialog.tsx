import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { resolveColumnIds, type ColumnOption } from '@/hooks/use-column-config';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function ConfigureColumnsDialog({
  open,
  onOpenChange,
  columns,
  visible,
  defaultVisible,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: ColumnOption[];
  visible: Set<string>;
  defaultVisible: string[];
  onApply: (ids: Set<string>) => void;
}) {
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState(() => new Set(visible));

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setDraft(new Set(visible));
  }, [open, visible]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return columns;
    return columns.filter((column) => column.label.toLowerCase().includes(q));
  }, [columns, query]);

  function toggle(id: string, locked: boolean | undefined, checked: boolean) {
    if (locked) return;
    setDraft((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader className="text-center">
          <DialogTitle>Configure Columns</DialogTitle>
          <DialogDescription>Choose which columns to display.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search.."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="max-h-72 overflow-y-auto">
          {filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No columns match that search.
            </p>
          ) : (
            <ul className="flex flex-col">
              {filtered.map((column) => {
                const checked = draft.has(column.id);
                const inputId = `column-${column.id}`;
                return (
                  <li
                    key={column.id}
                    className="flex items-center gap-3 border-b py-3 last:border-b-0"
                  >
                    <Checkbox
                      id={inputId}
                      checked={checked}
                      disabled={column.locked}
                      onCheckedChange={(value) => toggle(column.id, column.locked, value === true)}
                      aria-label={column.label}
                    />
                    <Label htmlFor={inputId} className="flex-1 font-normal">
                      {column.label}
                    </Label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <DialogFooter className="justify-between sm:justify-between">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setDraft(resolveColumnIds(columns, defaultVisible, defaultVisible))}
          >
            Reset
          </Button>
          <Button
            type="button"
            onClick={() => {
              onApply(draft);
              onOpenChange(false);
            }}
          >
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
