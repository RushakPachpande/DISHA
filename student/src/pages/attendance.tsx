import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Html5Qrcode } from 'html5-qrcode';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api, ApiError } from '@/lib/api';

function extractToken(text: string) {
  try {
    const url = new URL(text);
    return url.searchParams.get('t') ?? text;
  } catch {
    const match = text.match(/[?&]t=([^&]+)/);
    return match ? decodeURIComponent(match[1]!) : text;
  }
}

export function AttendancePage() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);

  async function mark(token: string) {
    if (!navigator.geolocation) {
      toast.error('Location is required. Enable location and retry.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await api<{ message: string }>('/api/attendance/validate-and-mark', {
            method: 'POST',
            body: JSON.stringify({
              token,
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
            }),
          });
          setStatus(res.message);
          toast.success(res.message);
        } catch (err) {
          toast.error(err instanceof ApiError ? err.message : 'Attendance failed');
        }
      },
      () => toast.error('Location permission is required. Enable location and retry.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  useEffect(() => {
    const t = params.get('t');
    if (t) void mark(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startScan() {
    setScanning(true);
    const scanner = new Html5Qrcode('qr-reader');
    scannerRef.current = scanner;
    await scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: 220 },
      (decoded) => {
        void scanner.stop();
        setScanning(false);
        void mark(extractToken(decoded));
      },
      () => undefined,
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Mark attendance</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {status ? <p className="text-sm text-brand-green">{status}</p> : null}
        <div id="qr-reader" className="overflow-hidden rounded-lg" />
        <Button disabled={scanning} onClick={() => void startScan()}>
          {scanning ? 'Scanning…' : 'Scan QR'}
        </Button>
        <p className="text-xs text-muted-foreground">
          Stay inside the campus radius. Duplicate scans are rejected.
        </p>
      </CardContent>
    </Card>
  );
}
