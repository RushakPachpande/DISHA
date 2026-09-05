import { Camera, CheckCircle2, Loader2, MapPin, ShieldAlert, XCircle } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { classifyDevice, type DeviceKind, type HardwareProbe } from '@/lib/attendance-permissions';

type Props = {
  probe: HardwareProbe | null;
  checking: boolean;
  enabling: boolean;
  onEnableAccess: () => void;
  onRetry: () => void;
  /** Hide camera checklist for location check-in sessions. */
  locationOnly?: boolean;
};

export function AttendancePermissionGate({
  probe,
  checking,
  enabling,
  onEnableAccess,
  onRetry,
  locationOnly = false,
}: Props) {
  const device = classifyDevice();
  const busy = checking || enabling;
  const { locationStatus, cameraStatus } = permissionStatuses(probe, locationOnly);
  const steps = stepsFor(probe, device, locationOnly);

  return (
    <Card className="border-l-4 border-l-amber-500">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <ShieldAlert className="size-5 text-amber-600 dark:text-amber-400" />
          {locationOnly ? 'Allow location access' : 'Allow camera and location'}
        </CardTitle>
        <CardDescription>
          {locationOnly
            ? 'Location is needed to confirm you are inside the attendance zone.'
            : 'Camera and location are needed to scan the attendance QR code and confirm you are on site.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {checking && !probe ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> {locationOnly ? 'Checking location…' : 'Checking camera and location…'}
          </p>
        ) : null}

        {probe?.kind === 'in-app' ? (
          <Alert variant="warning">
            <AlertTitle>Open in Safari or Chrome</AlertTitle>
            <AlertDescription>
              Location{locationOnly ? '' : ' and camera'} do not work inside Instagram, WhatsApp, or
              similar in-app browsers. Open this link in your phone&apos;s native browser, then
              return to attendance.
            </AlertDescription>
          </Alert>
        ) : null}

        {probe?.kind === 'insecure' ? (
          <Alert variant="destructive">
            <AlertTitle>HTTPS required</AlertTitle>
            <AlertDescription>
              Location{locationOnly ? '' : ' and camera'} only work on a secure page. Open the
              student app at the <span className="font-mono">https://</span> address, then return
              here.
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="space-y-2">
          <StatusRow icon={MapPin} label="Location" status={locationStatus} busy={busy} />
          {!locationOnly ? (
            <StatusRow icon={Camera} label="Back camera" status={cameraStatus} busy={busy} />
          ) : null}
        </div>

        {steps.items.length > 0 ? (
          <div className="rounded-lg bg-muted/60 p-4 dark:bg-muted/40">
            <p className="mb-2 text-sm font-medium">{steps.title}</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              {steps.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ol>
          </div>
        ) : null}

        {probe?.kind === 'needs-prompt' ? (
          <p className="text-sm text-muted-foreground">
            {locationOnly
              ? 'The browser will ask for location. Allow it so you can check in at the venue.'
              : 'The browser will ask for location and camera. Allow both so you can scan the attendance QR with the back camera.'}
          </p>
        ) : null}

        {probe?.kind === 'needs-prompt' ? (
          <Button size="lg" className="w-full" disabled={busy} onClick={onEnableAccess}>
            {busy ? <Spinner data-icon="inline-start" /> : <ShieldAlert data-icon="inline-start" />}
            {enabling ? 'Waiting for permission…' : 'Enable access'}
          </Button>
        ) : probe && probe.kind !== 'insecure' ? (
          <Button size="lg" className="w-full" disabled={busy} onClick={onRetry}>
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <CheckCircle2 data-icon="inline-start" />
            )}
            {checking ? 'Checking…' : 'I’ve allowed it — Try again'}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

type Status = 'idle' | 'checking' | 'ready' | 'blocked' | 'unavailable';

function permissionStatuses(
  probe: HardwareProbe | null,
  locationOnly: boolean,
): { locationStatus: Status; cameraStatus: Status } {
  if (!probe) return { locationStatus: 'idle', cameraStatus: 'idle' };
  if (probe.kind === 'in-app' || probe.kind === 'insecure') {
    return { locationStatus: 'unavailable', cameraStatus: locationOnly ? 'idle' : 'unavailable' };
  }
  if (probe.kind === 'needs-prompt')
    return { locationStatus: 'idle', cameraStatus: locationOnly ? 'idle' : 'idle' };
  if (probe.kind === 'ready')
    return { locationStatus: 'ready', cameraStatus: locationOnly ? 'idle' : 'ready' };
  if (probe.kind === 'blocked') {
    return {
      locationStatus: probe.locationDenied ? 'blocked' : 'ready',
      cameraStatus: locationOnly ? 'idle' : probe.cameraDenied ? 'blocked' : 'ready',
    };
  }
  if (probe.kind === 'location')
    return { locationStatus: 'blocked', cameraStatus: locationOnly ? 'idle' : 'idle' };
  return { locationStatus: 'ready', cameraStatus: locationOnly ? 'idle' : 'blocked' };
}

function StatusRow({
  icon: Icon,
  label,
  status,
  busy,
}: {
  icon: typeof MapPin;
  label: string;
  status: Status;
  busy: boolean;
}) {
  if (status === 'idle') return null;
  const badge = statusBadge(status, busy);
  return (
    <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
      <div className="flex items-center gap-2">
        <Icon className="size-4 text-muted-foreground" />
        <span className="text-sm font-medium">{label}</span>
      </div>
      <Badge variant={badge.variant} className="gap-1">
        {badge.icon}
        {badge.label}
      </Badge>
    </div>
  );
}

function statusBadge(
  status: Status,
  busy: boolean,
): {
  variant: 'default' | 'secondary' | 'outline' | 'success' | 'warning';
  label: string;
  icon: React.ReactNode;
} {
  if (busy && status !== 'ready') {
    return {
      variant: 'secondary',
      label: 'Checking…',
      icon: <Loader2 className="size-3 animate-spin" />,
    };
  }
  switch (status) {
    case 'ready':
      return { variant: 'success', label: 'Ready', icon: <CheckCircle2 className="size-3" /> };
    case 'blocked':
      return { variant: 'warning', label: 'Blocked', icon: <XCircle className="size-3" /> };
    case 'unavailable':
      return { variant: 'outline', label: 'Unavailable', icon: <XCircle className="size-3" /> };
    default:
      return { variant: 'secondary', label: 'Idle', icon: null };
  }
}

function stepsFor(
  probe: HardwareProbe | null,
  device: DeviceKind,
  locationOnly = false,
): { title: string; items: string[] } {
  if (
    !probe ||
    probe.kind === 'needs-prompt' ||
    probe.kind === 'in-app' ||
    probe.kind === 'insecure'
  ) {
    return { title: '', items: [] };
  }
  if (probe.kind === 'blocked') {
    return {
      title: locationOnly
        ? 'Allow location for this site'
        : 'Allow camera and location for this site',
      items: blockedSteps(device),
    };
  }
  if (probe.kind === 'location' && probe.issue === 'permission-denied') {
    return { title: 'Allow location for this site', items: blockedSteps(device) };
  }
  if (!locationOnly && probe.kind === 'camera' && probe.issue === 'permission-denied') {
    return { title: 'Allow camera for this site', items: blockedSteps(device) };
  }
  if (probe.kind === 'location' && (probe.issue === 'services-off' || probe.issue === 'timeout')) {
    return {
      title: 'Turn on phone location',
      items: gpsOffSteps(device, probe.issue === 'timeout'),
    };
  }
  if (probe.kind === 'camera' && probe.issue === 'in-use') {
    return {
      title: 'Camera is busy',
      items: [
        'Close other apps that might be using the camera (video calls, the Camera app).',
        'Return here and tap I’ve allowed it — Try again.',
      ],
    };
  }
  if (probe.kind === 'camera' && probe.issue === 'not-found') {
    return {
      title: 'No camera available',
      items: [
        'Make sure this phone has a working camera.',
        'If another app is using it, close that app and tap I’ve allowed it — Try again.',
      ],
    };
  }
  return { title: '', items: [] };
}

function blockedSteps(device: DeviceKind): string[] {
  if (device === 'ios-safari' || device === 'ios-chrome') {
    return [
      'Tap AA (or the site name) in the address bar.',
      'Tap Website Settings.',
      'Set Camera and Location to Allow.',
      'Return here and tap I’ve allowed it — Try again.',
    ];
  }
  if (device === 'android-chrome') {
    return [
      'Tap the lock icon next to the website address.',
      'Open Permissions and set Camera and Location to Allow.',
      'Return here and tap I’ve allowed it — Try again.',
    ];
  }
  return [
    'Open this site’s settings in the address bar (lock icon or site name).',
    'Set Camera and Location to Allow.',
    'Return here and tap I’ve allowed it — Try again.',
  ];
}

function gpsOffSteps(device: DeviceKind, timedOut: boolean): string[] {
  const items =
    device === 'ios-safari' || device === 'ios-chrome'
      ? [
          'Swipe down from the top-right to open Control Center.',
          'Turn on the Location arrow.',
          'If it is still off: Settings → Privacy & Security → Location Services → On, and allow Safari Websites.',
        ]
      : ['Swipe down and turn Location on (Precise / High accuracy if shown).'];
  if (timedOut) items.push('If you are indoors, step toward a window or outside.');
  items.push('Return here and tap I’ve allowed it — Try again.');
  return items;
}
