import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Plus, Trash2, UserCog, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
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

type Spec = { id: string; name: string; active: boolean };
type SortKey = 'name' | 'status';

const SPEC_SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'status', label: 'Status' },
];

export function SpecializationsPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [editTarget, setEditTarget] = useState<Spec | null>(null);
  const [editName, setEditName] = useState('');
  const [saving, setSaving] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Spec | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Spec | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkDeactivateOpen, setBulkDeactivateOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [createError, setCreateError] = useState('');
  const [editError, setEditError] = useState('');
  const { sortBy, sortDir, onSort, setSort } = useTableSort<SortKey>('name');

  const list = useQuery({
    queryKey: ['specs-all'],
    queryFn: () => api<{ specializations: Spec[] }>('/api/specializations/all'),
  });

  const specs = list.data?.specializations ?? [];
  const rows = useMemo(
    () =>
      sortRecords(specs, sortBy || 'name', sortDir, {
        name: (s) => s.name,
        status: (s) => s.active,
      }),
    [specs, sortBy, sortDir],
  );
  const pageIds = useMemo(() => rows.map((s) => s.id), [rows]);
  const selection = useTableSelection({
    pageIds,
    filterKey: 'specs',
  });

  async function create() {
    if (!name.trim()) {
      setCreateError('Specialization name is required.');
      return;
    }
    setCreateError('');
    setCreating(true);
    try {
      await api('/api/specializations', { method: 'POST', body: JSON.stringify({ name }) });
      setName('');
      await invalidateSpecs();
      toast.success('Specialization created');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  }

  async function saveEdit() {
    if (!editTarget) return;
    if (!editName.trim()) {
      setEditError('Specialization name is required.');
      return;
    }
    setEditError('');
    setSaving(true);
    try {
      await api(`/api/specializations/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editName.trim() }),
      });
      await invalidateSpecs();
      toast.success('Specialization updated');
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  async function invalidateSpecs() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['specs-all'] }),
      qc.invalidateQueries({ queryKey: ['specializations'] }),
    ]);
  }

  async function setActive(spec: Spec, active: boolean) {
    try {
      await api(`/api/specializations/${spec.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active }),
      });
      await invalidateSpecs();
      toast.success(active ? 'Specialization activated' : 'Specialization deactivated');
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
          api(`/api/specializations/${id}`, { method: 'PATCH', body: JSON.stringify({ active }) }),
        ),
      );
      await invalidateSpecs();
      toast.success(
        active
          ? `Activated ${ids.length} specialization${ids.length === 1 ? '' : 's'}`
          : `Deactivated ${ids.length} specialization${ids.length === 1 ? '' : 's'}`,
      );
      selection.clear();
      setBulkDeactivateOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  async function deleteSpec(password: string) {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/specializations/${deleteTarget.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      await invalidateSpecs();
      toast.success('Specialization deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  async function bulkDelete(password: string) {
    const ids = [...selection.selectedIds];
    setDeleting(true);
    try {
      await Promise.all(
        ids.map((id) =>
          api(`/api/specializations/${id}`, { method: 'DELETE', body: JSON.stringify({ password }) }),
        ),
      );
      await invalidateSpecs();
      toast.success(`Deleted ${ids.length} specialization${ids.length === 1 ? '' : 's'}`);
      selection.clear();
      setBulkDeleteOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <PageShell>
      <PageHeader
        title="Specializations"
        description="Rename specializations, activate or deactivate them, or delete them."
      />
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
          options={SPEC_SORT_OPTIONS}
          defaultLabel="Name"
        />
      </div>
      <TableSelectBar selection={selection}>
        <Button size="sm" variant="secondary" onClick={() => void bulkSetActive(true)}>
          <UserCog className="size-4" />
          Activate
        </Button>
        <Button size="sm" variant="outline" onClick={() => setBulkDeactivateOpen(true)}>
          <UserX className="size-4" />
          Deactivate
        </Button>
        <Button size="sm" variant="destructive" onClick={() => setBulkDeleteOpen(true)}>
          <Trash2 className="size-4" />
          Delete
        </Button>
      </TableSelectBar>
      <ResponsiveRecordList
        table={
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <TableSelectCheckbox selection={selection} entityLabel="specializations" />
                  </TableHead>
                  <SortableHead label="Name" column="name" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="start" />
                  <SortableHead label="Status" column="status" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                  <TableHead className="w-48">Actions</TableHead>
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
                    <TableCell align="start" wrap className="font-medium">
                      {s.name}
                    </TableCell>
                    <TableCell>
                      <Badge variant={s.active ? 'success' : 'outline'}>{s.active ? 'Active' : 'Inactive'}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        <Button
                          size="icon"
                          variant="outline"
                          aria-label="Edit specialization"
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
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete ${s.name}`}
                          onClick={() => setDeleteTarget(s)}
                        >
                          <Trash2 />
                        </Button>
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
            <TableSelectPageLabel selection={selection} entityLabel="specializations" />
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
                aria-label="Edit specialization"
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
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Delete ${s.name}`}
                onClick={() => setDeleteTarget(s)}
              >
                <Trash2 />
              </Button>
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
            <DialogTitle>Edit specialization</DialogTitle>
          </DialogHeader>
          <fieldset disabled={saving} className="contents">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="spec-name">Name</Label>
            <Input id="spec-name" value={editName} onChange={(e) => setEditName(e.target.value)} disabled={saving} aria-invalid={!!editError} />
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
        title="Deactivate specialization"
        description={`${deactivateTarget?.name ?? 'This specialization'} will no longer be available for new students.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => {
          if (deactivateTarget) void setActive(deactivateTarget, false);
        }}
      />

      <ConfirmDialog
        open={bulkDeactivateOpen}
        onOpenChange={setBulkDeactivateOpen}
        title="Deactivate selected specializations"
        description={`${selection.selectedCount} specialization${selection.selectedCount === 1 ? '' : 's'} will no longer be available for new students.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => void bulkSetActive(false)}
      />

      <DeleteUserDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
        kind="specialization"
        name={deleteTarget?.name ?? ''}
        loading={deleting}
        onConfirm={(password) => void deleteSpec(password)}
      />

      <DeleteUserDialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => {
          if (!open && !deleting) setBulkDeleteOpen(false);
        }}
        kind="specialization"
        name={`${selection.selectedCount} selected specialization${selection.selectedCount === 1 ? '' : 's'}`}
        loading={deleting}
        onConfirm={(password) => void bulkDelete(password)}
      />
    </PageShell>
  );
}
