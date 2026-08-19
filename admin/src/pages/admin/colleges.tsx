import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Plus, UserCog, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { SortableHead } from '@/components/sortable-head';
import { TableSelectBar, TableSelectCheckbox, TableSelectPageLabel } from '@/components/table-select-bar';
import { TableSortSelect } from '@/components/table-sort-select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useTableSelection } from '@/hooks/use-table-selection';
import { useTableSort } from '@/hooks/use-table-sort';
import { api, ApiError } from '@/lib/api';
import { sortRecords } from '@/lib/sort-records';

type College = { id: string; name: string; active: boolean };
type SortKey = 'name' | 'status';

const COLLEGE_SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'status', label: 'Status' },
];

export function CollegesPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [editTarget, setEditTarget] = useState<College | null>(null);
  const [editName, setEditName] = useState('');
  const [saving, setSaving] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<College | null>(null);
  const [bulkDeactivateOpen, setBulkDeactivateOpen] = useState(false);
  const [createError, setCreateError] = useState('');
  const [editError, setEditError] = useState('');
  const { sortBy, sortDir, onSort, setSort } = useTableSort<SortKey>('name');

  const list = useQuery({
    queryKey: ['colleges-all'],
    queryFn: () => api<{ colleges: College[] }>('/api/colleges/all'),
  });

  const colleges = list.data?.colleges ?? [];
  const rows = useMemo(
    () =>
      sortRecords(colleges, sortBy || 'name', sortDir, {
        name: (s) => s.name,
        status: (s) => s.active,
      }),
    [colleges, sortBy, sortDir],
  );
  const pageIds = useMemo(() => rows.map((s) => s.id), [rows]);
  const selection = useTableSelection({
    pageIds,
    filterKey: 'colleges',
  });

  async function create() {
    if (!name.trim()) {
      setCreateError('College name is required.');
      return;
    }
    setCreateError('');
    setCreating(true);
    try {
      await api('/api/colleges', { method: 'POST', body: JSON.stringify({ name }) });
      setName('');
      await qc.invalidateQueries({ queryKey: ['colleges-all'] });
      toast.success('College created');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  }

  async function saveEdit() {
    if (!editTarget) return;
    if (!editName.trim()) {
      setEditError('College name is required.');
      return;
    }
    setEditError('');
    setSaving(true);
    try {
      await api(`/api/colleges/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editName.trim() }),
      });
      await qc.invalidateQueries({ queryKey: ['colleges-all'] });
      toast.success('College updated');
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  async function setActive(college: College, active: boolean) {
    try {
      if (active) {
        await api(`/api/colleges/${college.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: true }),
        });
      } else {
        await api(`/api/colleges/${college.id}`, { method: 'DELETE' });
      }
      await qc.invalidateQueries({ queryKey: ['colleges-all'] });
      toast.success(active ? 'College activated' : 'College deactivated');
      setDeactivateTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  async function bulkSetActive(active: boolean) {
    const ids = [...selection.selectedIds];
    try {
      await Promise.all(
        ids.map((id) =>
          active
            ? api(`/api/colleges/${id}`, { method: 'PATCH', body: JSON.stringify({ active: true }) })
            : api(`/api/colleges/${id}`, { method: 'DELETE' }),
        ),
      );
      await qc.invalidateQueries({ queryKey: ['colleges-all'] });
      toast.success(
        active
          ? `Activated ${ids.length} college${ids.length === 1 ? '' : 's'}`
          : `Deactivated ${ids.length} college${ids.length === 1 ? '' : 's'}`,
      );
      selection.clear();
      setBulkDeactivateOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Colleges" description="Add colleges and activate or deactivate them for student registration." />
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="flex flex-1 flex-col gap-1.5">
          <Input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} disabled={creating} aria-invalid={!!createError} />
          {createError ? <p className="text-sm text-destructive">{createError}</p> : null}
        </div>
        <Button disabled={creating} onClick={() => void create()}>
          {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          {creating ? 'Adding…' : 'Add'}
        </Button>
        <TableSortSelect
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={onSort}
          onSetSort={setSort}
          onClear={() => setSort('name')}
          options={COLLEGE_SORT_OPTIONS}
          defaultLabel="Name"
        />
      </div>
      <TableSelectBar selection={selection}>
        <Button size="sm" variant="secondary" onClick={() => void bulkSetActive(true)}>
          <UserCog className="size-4" />
          <span className="hidden sm:inline">Activate</span>
        </Button>
        <Button size="sm" variant="destructive" onClick={() => setBulkDeactivateOpen(true)}>
          <UserX className="size-4" />
          <span className="hidden sm:inline">Deactivate</span>
        </Button>
      </TableSelectBar>
      <ResponsiveRecordList
        table={
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <TableSelectCheckbox selection={selection} entityLabel="colleges" />
                  </TableHead>
                  <SortableHead label="Name" column="name" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  <SortableHead label="Status" column="status" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  <TableHead className="w-40" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <Checkbox
                        checked={selection.selectedIds.has(s.id)}
                        onCheckedChange={(checked) => selection.toggleOne(s.id, checked === true)}
                        aria-label={`Select ${s.name}`}
                      />
                    </TableCell>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell>
                      <Badge variant={s.active ? 'success' : 'outline'}>{s.active ? 'Active' : 'Inactive'}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          size="icon"
                          variant="outline"
                          aria-label="Edit college"
                          onClick={() => {
                            setEditTarget(s);
                            setEditName(s.name);
                            setEditError('');
                          }}
                        >
                          <Pencil />
                        </Button>
                        {s.active ? (
                          <Button size="sm" variant="outline" onClick={() => setDeactivateTarget(s)}>
                            Deactivate
                          </Button>
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => void setActive(s, true)}>
                            Activate
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        }
        cards={
          <>
            <TableSelectPageLabel selection={selection} entityLabel="colleges" />
            {rows.map((s) => (
          <RecordCard key={s.id}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={selection.selectedIds.has(s.id)}
                  onCheckedChange={(checked) => selection.toggleOne(s.id, checked === true)}
                  aria-label={`Select ${s.name}`}
                />
                <p className="font-medium">{s.name}</p>
              </div>
              <Badge variant={s.active ? 'success' : 'outline'}>{s.active ? 'Active' : 'Inactive'}</Badge>
            </div>
            <div className="flex justify-end gap-1">
              <Button
                size="icon"
                variant="outline"
                aria-label="Edit college"
                onClick={() => {
                  setEditTarget(s);
                  setEditName(s.name);
                    setEditError('');
                }}
              >
                <Pencil />
              </Button>
              {s.active ? (
                <Button size="sm" variant="outline" onClick={() => setDeactivateTarget(s)}>
                  Deactivate
                </Button>
              ) : (
                <Button size="sm" variant="outline" onClick={() => void setActive(s, true)}>
                  Activate
                </Button>
              )}
            </div>
          </RecordCard>
            ))}
          </>
        }
      />

      <Dialog
        open={!!editTarget}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) setEditTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit college</DialogTitle>
          </DialogHeader>
          <fieldset disabled={saving} className="contents">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="college-name">Name</Label>
            <Input id="college-name" value={editName} onChange={(e) => setEditName(e.target.value)} disabled={saving} aria-invalid={!!editError} />
            {editError ? <p className="text-sm text-destructive">{editError}</p> : null}
          </div>
          </fieldset>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)} disabled={saving}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void saveEdit()}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
              {saving ? 'Saving changes…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deactivateTarget}
        onOpenChange={(open) => {
          if (!open) setDeactivateTarget(null);
        }}
        title="Deactivate college"
        description={`${deactivateTarget?.name ?? 'This college'} will no longer be available for new students.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => {
          if (deactivateTarget) void setActive(deactivateTarget, false);
        }}
      />

      <ConfirmDialog
        open={bulkDeactivateOpen}
        onOpenChange={setBulkDeactivateOpen}
        title="Deactivate selected colleges"
        description={`${selection.selectedCount} college${selection.selectedCount === 1 ? '' : 's'} will no longer be available for new students.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => void bulkSetActive(false)}
      />
    </div>
  );
}
