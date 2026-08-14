import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { RecordCard, ResponsiveRecordList } from '@/components/responsive-record-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';

type Spec = { id: string; name: string; active: boolean };

export function SpecializationsPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [editTarget, setEditTarget] = useState<Spec | null>(null);
  const [editName, setEditName] = useState('');
  const [saving, setSaving] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Spec | null>(null);

  const list = useQuery({
    queryKey: ['specs-all'],
    queryFn: () => api<{ specializations: Spec[] }>('/api/specializations/all'),
  });

  async function create() {
    setCreating(true);
    try {
      await api('/api/specializations', { method: 'POST', body: JSON.stringify({ name }) });
      setName('');
      await qc.invalidateQueries({ queryKey: ['specs-all'] });
      toast.success('Specialization created');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  }

  async function saveEdit() {
    if (!editTarget) return;
    setSaving(true);
    try {
      await api(`/api/specializations/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editName.trim() }),
      });
      await qc.invalidateQueries({ queryKey: ['specs-all'] });
      toast.success('Specialization updated');
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  async function setActive(spec: Spec, active: boolean) {
    try {
      if (active) {
        await api(`/api/specializations/${spec.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: true }),
        });
      } else {
        await api(`/api/specializations/${spec.id}`, { method: 'DELETE' });
      }
      await qc.invalidateQueries({ queryKey: ['specs-all'] });
      toast.success(active ? 'Specialization activated' : 'Specialization deactivated');
      setDeactivateTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Specializations" description="Rename specializations and activate or deactivate them." />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <Button disabled={creating || !name.trim()} onClick={() => void create()}>
          {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          Add
        </Button>
      </div>
      <ResponsiveRecordList
        table={
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-40" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {(list.data?.specializations ?? []).map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell>
                      <Badge variant={s.active ? 'success' : 'outline'}>{s.active ? 'Active' : 'Inactive'}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          size="icon"
                          variant="outline"
                          aria-label="Edit specialization"
                          onClick={() => {
                            setEditTarget(s);
                            setEditName(s.name);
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
        cards={(list.data?.specializations ?? []).map((s) => (
          <RecordCard key={s.id}>
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium">{s.name}</p>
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
      />

      <Dialog
        open={!!editTarget}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit specialization</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="spec-name">Name</Label>
            <Input id="spec-name" value={editName} onChange={(e) => setEditName(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button disabled={saving || !editName.trim()} onClick={() => void saveEdit()}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
              Save changes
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
    </div>
  );
}
