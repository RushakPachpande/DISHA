import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';

type Group = {
  id: string;
  code: string;
  name: string;
  capacity: number;
  memberCount: number;
  full: boolean;
  active: boolean;
};

export function GroupsPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [editTarget, setEditTarget] = useState<Group | null>(null);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editCapacity, setEditCapacity] = useState(8);
  const [editActive, setEditActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Group | null>(null);

  const list = useQuery({
    queryKey: ['groups-all'],
    queryFn: () => api<{ groups: Group[] }>('/api/groups/all'),
  });

  async function create() {
    setCreating(true);
    try {
      await api('/api/groups', { method: 'POST', body: JSON.stringify({ name }) });
      setName('');
      await qc.invalidateQueries({ queryKey: ['groups-all'] });
      toast.success('Group created');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  }

  async function saveEdit(active = editActive) {
    if (!editTarget) return;
    setSaving(true);
    try {
      await api(`/api/groups/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          code: editCode.trim(),
          capacity: editCapacity,
          active,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['groups-all'] });
      toast.success('Group updated');
      setEditTarget(null);
      setDeactivateTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">Groups</h1>
        <p className="text-sm text-muted-foreground">Create groups and edit name, code, capacity, and status.</p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input placeholder="New group name" value={name} onChange={(e) => setName(e.target.value)} />
        <Button disabled={creating || !name.trim()} onClick={() => void create()}>
          {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          Add
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Code</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Occupancy</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="w-24" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {(list.data?.groups ?? []).map((g) => (
            <TableRow key={g.id}>
              <TableCell>{g.code}</TableCell>
              <TableCell className="font-medium">{g.name}</TableCell>
              <TableCell>
                {g.memberCount} / {g.capacity}
                {g.full ? ' · Full' : ''}
              </TableCell>
              <TableCell>
                <Badge variant={g.active ? 'success' : 'outline'}>{g.active ? 'Active' : 'Inactive'}</Badge>
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  <Button
                    size="icon"
                    variant="outline"
                    aria-label="Edit group"
                    onClick={() => {
                      setEditTarget(g);
                      setEditName(g.name);
                      setEditCode(g.code);
                      setEditCapacity(g.capacity);
                      setEditActive(g.active);
                    }}
                  >
                    <Pencil className="size-4" />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog
        open={!!editTarget}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit group</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="group-name">Name</Label>
              <Input id="group-name" value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="group-code">Code</Label>
              <Input id="group-code" value={editCode} onChange={(e) => setEditCode(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="group-capacity">Capacity</Label>
              <Input
                id="group-capacity"
                type="number"
                min={1}
                value={editCapacity}
                onChange={(e) => setEditCapacity(Number(e.target.value))}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={editActive} onCheckedChange={(checked) => setEditActive(checked === true)} />
              Active
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={saving || !editName.trim() || !editCode.trim()}
              onClick={() => {
                if (editTarget?.active && !editActive) {
                  setDeactivateTarget(editTarget);
                  return;
                }
                void saveEdit();
              }}
            >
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
        title="Deactivate group"
        description={`${deactivateTarget?.name ?? 'This group'} will no longer be available for new selections.`}
        confirmLabel="Deactivate"
        variant="destructive"
        onConfirm={() => void saveEdit(false)}
      />
    </div>
  );
}
