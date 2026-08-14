import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Html5Qrcode } from 'html5-qrcode';
import { CheckCircle2, MapPin, Navigation, QrCode, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { api, ApiError } from '@/lib/api';

type ViewState =
  | { kind: 'ready' }
  | { kind: 'scanning' }
  | { kind: 'location' }
  | { kind: 'geofence'; distance: number; radius: number }
  | { kind: 'duplicate' }
  | { kind: 'success'; message: string; at: string };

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
  const [view, setView] = useState<ViewState>({ kind: 'ready' });
  const scannerRef = useRef<Html5Qrcode | null>(null);

  async function mark(token: string) {
    if (!navigator.geolocation) {
      setView({ kind: 'location' });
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
          setView({ kind: 'success', message: res.message, at: new Date().toLocaleTimeString() });
          toast.success(res.message);
        } catch (err) {
          if (err instanceof ApiError && err.code === 'OUTSIDE_GEOFENCE') {
            const data = err.data as { distanceMeters?: number; radiusMeters?: number } | undefined;
            setView({
              kind: 'geofence',
              distance: data?.distanceMeters ?? 0,
              radius: data?.radiusMeters ?? 0,
            });
            return;
          }
          if (err instanceof ApiError && err.code === 'DUPLICATE_ATTENDANCE') {
            setView({ kind: 'duplicate' });
            return;
          }
          toast.error(err instanceof ApiError ? err.message : 'Attendance failed');
          setView({ kind: 'ready' });
        }
      },
      () => setView({ kind: 'location' }),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  useEffect(() => {
    const t = params.get('t');
    if (t) void mark(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startScan() {
    setView({ kind: 'scanning' });
    const scanner = new Html5Qrcode('qr-reader');
    scannerRef.current = scanner;
    await scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: 220 },
      (decoded) => {
        void scanner.stop();
        setView({ kind: 'ready' });
        void mark(extractToken(decoded));
      },
      () => undefined,
    );
  }

  if (view.kind === 'success') {
    return (
      <Card className="mx-auto max-w-lg">
        <CardContent className="flex flex-col items-center gap-3 pt-8 text-center">
          <CheckCircle2 className="scale-in size-14 text-brand-green" />
          <h1 className="font-display text-2xl font-bold">Attendance marked</h1>
          <p className="text-sm text-muted-foreground">{view.message}</p>
          <p className="text-xs text-muted-foreground">Marked at {view.at}</p>
        </CardContent>
      </Card>
    );
  }

  if (view.kind === 'location') {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MapPin /> Location required
          </CardTitle>
          <CardDescription>We need your current location to verify that you are at the ASM venue.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button size="lg" onClick={() => setView({ kind: 'ready' })}>
            Enable location and try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (view.kind === 'geofence') {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Navigation /> You're outside the attendance zone
          </CardTitle>
          <CardDescription>Move closer to the ASM venue and try again.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm">
            Distance detected: <span className="font-semibold">{view.distance} m</span>
          </p>
          <p className="text-sm">
            Allowed: <span className="font-semibold">{view.radius} m</span>
          </p>
          <Button size="lg" onClick={() => setView({ kind: 'ready' })}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (view.kind === 'duplicate') {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert /> Already marked
          </CardTitle>
          <CardDescription>Your attendance has already been recorded for this session.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader>
        <CardTitle>Mark attendance</CardTitle>
        <CardDescription>Scan the QR displayed by ASM. Location verification is enabled.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="relative overflow-hidden rounded-xl border bg-tech-navy">
          <div id="qr-reader" className="min-h-56" />
          <div className="pointer-events-none absolute inset-8 rounded-lg border-2 border-brand-green/70" />
        </div>
        <Button size="lg" variant="success" disabled={view.kind === 'scanning'} onClick={() => void startScan()}>
          {view.kind === 'scanning' ? <Spinner data-icon="inline-start" /> : <QrCode data-icon="inline-start" />}
          {view.kind === 'scanning' ? 'Scanning…' : 'Scan QR'}
        </Button>
      </CardContent>
    </Card>
  );
}
