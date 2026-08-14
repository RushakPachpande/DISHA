import { useState } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { BrandMark } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';

export function AttendanceQrPage() {
  const { id } = useParams();
  const [qr, setQr] = useState<string | null>(null);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [present, setPresent] = useState(false);
  const q = useQuery({
    queryKey: ['att-qr', id],
    queryFn: () =>
      api<{ session: { name: string; active: boolean; presentCount: number; endsAt?: string } }>(
        `/api/attendance/admin/${id}/qr`,
      ),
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

  if (present) {
    return (
      <div className="hero-mesh-dark fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 p-6 text-white">
        <BrandMark variant="hero" inverted subtitle="PGDM Induction" />
        <p className="font-display text-2xl font-bold tracking-wide uppercase">{q.data?.session.name ?? 'Attendance'}</p>
        {qr ? (
          <img src={qr} alt="Attendance QR" className="w-full max-w-md rounded-2xl bg-white p-4" />
        ) : (
          <p>Activate to display a live QR.</p>
        )}
        <p className="text-lg">Scan to mark attendance</p>
        <p className="flex items-center gap-2 text-sm text-white/70">
          <Spinner /> {q.data?.session.presentCount ?? 0} present
        </p>
        <Button variant="outline" onClick={() => setPresent(false)}>
          Exit present mode
        </Button>
      </div>
    );
  }

  return (
    <Card className={cn('mx-auto max-w-lg')}>
      <CardHeader>
        <CardTitle>{q.data?.session.name ?? 'Attendance QR'}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col items-center gap-4">
        <p className="text-sm text-muted-foreground">Present: {q.data?.session.presentCount ?? 0}</p>
        {qr ? <img src={qr} alt="Attendance QR" className="w-72 rounded-xl bg-white p-2" /> : <p>Activate to display a live QR.</p>}
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={() => void activate()}>Activate / refresh QR</Button>
          <Button variant="outline" disabled={!qr} onClick={() => setPresent(true)}>
            Present mode
          </Button>
          <Button variant="warning" onClick={() => setDeactivateOpen(true)}>
            Deactivate
          </Button>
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
