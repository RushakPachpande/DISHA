import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import type { TableSelection } from '@/hooks/use-table-selection';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';

function headerAriaLabel(selection: TableSelection, entityLabel: string) {
  if (selection.selectScope === 'all') return 'Clear selection';
  if (selection.selectScope === 'page') {
    return selection.canSelectAll ? `Select all matching ${entityLabel}` : 'Clear selection';
  }
  return selection.canSelectAll ? 'Select this page' : `Select all ${entityLabel}`;
}

function pageLabel(selection: TableSelection) {
  if (selection.selectScope === 'all') return 'All matching selected';
  if (selection.selectScope === 'page') {
    return selection.canSelectAll ? 'This page selected' : 'All selected';
  }
  return selection.canSelectAll ? 'Select page' : 'Select all';
}

function selectionHint(selection: TableSelection) {
  if (selection.allMatchingSelected) return 'all matching';
  if (selection.selectScope === 'page') return selection.canSelectAll ? 'this page' : 'all';
  if (selection.somePageSelected && !selection.allPageSelected) return 'partial page';
  return null;
}

export function TableSelectCheckbox({
  selection,
  entityLabel = 'rows',
}: {
  selection: TableSelection;
  entityLabel?: string;
}) {
  return (
    <Checkbox
      checked={selection.headerChecked}
      disabled={selection.selectingAll || !selection.hasPageRows}
      onCheckedChange={() => void selection.cycleHeaderSelect()}
      aria-label={headerAriaLabel(selection, entityLabel)}
    />
  );
}

export function TableSelectPageLabel({
  selection,
  entityLabel = 'rows',
}: {
  selection: TableSelection;
  entityLabel?: string;
}) {
  if (!selection.hasPageRows) return null;
  return (
    <label className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
      <TableSelectCheckbox selection={selection} entityLabel={entityLabel} />
      {pageLabel(selection)}
    </label>
  );
}

export function TableSelectBar({
  selection,
  children,
}: {
  selection: TableSelection;
  children?: ReactNode;
}) {
  if (selection.selectedCount === 0) return null;
  const hint = selectionHint(selection);
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-muted/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm font-medium">
        {selection.selectedCount.toLocaleString()} selected
        {hint ? <span className="font-normal text-muted-foreground"> · {hint}</span> : null}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap [&>*:last-child:nth-child(odd)]:col-span-2">
        <Button size="sm" variant="outline" onClick={() => selection.clear()}>
          <X className="size-4" />
          Clear
        </Button>
        {children}
      </div>
    </div>
  );
}
