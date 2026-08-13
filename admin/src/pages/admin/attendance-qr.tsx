import { useState } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api, ApiError } from '@/lib/api';

export function AttendanceQrPage() {
  const { id } = useParams();
  const [qr, setQr] = useState<string | null>(null);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const q = useQuery({
    queryKey: ['att-qr', id],
    queryFn: () => api<{ session: { name: string; active: boolean; presentCount: number } }>(`/api/attendance/admin/${id}/qr`),
    refetchInterval: 5000,
  });

  async function activate() {
    try {
      const res = await api<{ qrDataUrl: string }>(`/api/attendance/admin/${id}/activate`, { method: 'POST' });
      setQr(res.qrDataUrl);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Activate failed');
    }
  }

  async function deactivate() {
    await api(`/api/attendance/admin/${id}/deactivate`, { method: 'POST' });
    setQr(null);
    setDeactivateOpen(false);
  }

  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader>
        <CardTitle>{q.data?.session.name ?? 'Attendance QR'}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col items-center gap-4">
        <p className="text-sm text-muted-foreground">Present: {q.data?.session.presentCount ?? 0}</p>
        {qr ? <img src={qr} alt="Attendance QR" className="w-72" /> : <p>Activate to display a live QR.</p>}
        <div className="flex gap-2">
          <Button onClick={() => void activate()}>Activate / refresh QR</Button>
          <Button variant="warning" onClick={() => setDeactivateOpen(true)}>Deactivate</Button>
        </div>
      </CardContent>
      <ConfirmDialog
        open={deactivateOpen}
        onOpenChange={setDeactivateOpen}
        title="Deactivate this QR session?"
        description="Students will no longer be able to mark attendance with the current code until you activate a new QR."
        confirmLabel="Deactivate"
        variant="warning"
        onConfirm={() => void deactivate()}
      />
    </Card>
  );
}
