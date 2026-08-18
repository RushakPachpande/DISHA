import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';

type Field = {
  id: string;
  label: string;
  type: 'text' | 'rating' | 'number' | 'dropdown';
  required: boolean;
  orderIndex: number;
  active: boolean;
};

export function DailyDashboardFieldsPage() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['mentor-dash-fields'],
    queryFn: () => api<{ fields: Field[] }>('/api/mentor/admin/fields'),
  });
  const [label, setLabel] = useState('');
  const [type, setType] = useState<Field['type']>('text');

  async function createField() {
    if (!label.trim()) return;
    try {
      await api('/api/mentor/admin/fields', {
        method: 'POST',
        body: JSON.stringify({ label: label.trim(), type, required: true }),
      });
      setLabel('');
      await qc.invalidateQueries({ queryKey: ['mentor-dash-fields'] });
      toast.success('Field added');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    }
  }

  async function toggleActive(field: Field, active: boolean) {
    try {
      await api(`/api/mentor/admin/fields/${field.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active }),
      });
      await qc.invalidateQueries({ queryKey: ['mentor-dash-fields'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Update failed');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Daily dashboard fields"
        description="Questions mentors answer each day about their group. Students never see these."
      />
      <div className="flex flex-col gap-2 rounded-lg border p-4 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Label>Label</Label>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} />
        </div>
        <div className="sm:w-40">
          <Label>Type</Label>
          <Select value={type} onValueChange={(v) => setType(v as Field['type'])}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="text">Text</SelectItem>
              <SelectItem value="rating">Rating (1–5)</SelectItem>
              <SelectItem value="number">Number</SelectItem>
              <SelectItem value="dropdown">Dropdown</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button onClick={() => void createField()}>
          <Plus className="size-4" />
          Add field
        </Button>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Label</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Active</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(list.data?.fields ?? []).map((field) => (
              <TableRow key={field.id}>
                <TableCell className="font-medium">{field.label}</TableCell>
                <TableCell>{field.type}</TableCell>
                <TableCell>
                  <Switch checked={field.active} onCheckedChange={(checked) => void toggleActive(field, checked)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
