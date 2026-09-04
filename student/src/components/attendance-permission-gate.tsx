import { Camera, CheckCircle2, MapPin, ShieldAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  classifyDevice,
  type CameraIssue,
  type DeviceKind,
  type HardwareProbe,
  type LocationIssue,
} from '@/lib/attendance-permissions';
import { cn } from '@/lib/utils';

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
  const locationOk = locationReady(probe);
  const cameraOk = cameraReady(probe);

  return (
    <div className="flex flex-col gap-4">
      {checking && !probe ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner /> {locationOnly ? 'Checking location…' : 'Checking camera and location…'}
        </p>
      ) : null}

      {probe?.kind === 'in-app' ? (
        <Alert variant="warning">
          <AlertTitle>Open in Safari or Chrome</AlertTitle>
          <AlertDescription>
            Location{locationOnly ? '' : ' and camera'} do not work inside Instagram, WhatsApp, or similar in-app
            browsers. Tap the menu and choose <span className="font-medium">Open in Safari</span> or{' '}
            <span className="font-medium">Open in Chrome</span>, then return to attendance.
          </AlertDescription>
        </Alert>
      ) : null}

      {probe?.kind === 'insecure' ? (
        <Alert variant="destructive">
          <AlertTitle>HTTPS required</AlertTitle>
          <AlertDescription>
            Location{locationOnly ? '' : ' and camera'} only work on a secure page. Open the student app at the{' '}
            <span className="font-mono">https://</span> address, then return here.
          </AlertDescription>
        </Alert>
      ) : null}

      <ChecklistRow
        icon={MapPin}
        label="Location"
        ok={locationOk}
        waiting={busy && !locationOk}
        detail={locationDetail(probe)}
      />
      {!locationOnly ? (
        <ChecklistRow
          icon={Camera}
          label="Back camera"
          ok={cameraOk}
          waiting={busy && !cameraOk}
          detail={cameraDetail(probe)}
        />
      ) : null}

      {probe && probe.kind !== 'needs-prompt' && probe.kind !== 'in-app' && probe.kind !== 'insecure' ? (
        <StepList probe={probe} device={device} locationOnly={locationOnly} />
      ) : null}

      {probe?.kind === 'needs-prompt' ? (
        <p className="text-sm text-muted-foreground">
          {locationOnly
            ? 'The browser will ask for location. Allow it so you can check in at the venue.'
            : 'The browser will ask for location and camera. Allow both so you can scan the attendance QR with the back camera.'}
        </p>
      ) : null}

      {probe?.kind === 'needs-prompt' ? (
        <Button size="lg" disabled={busy} onClick={onEnableAccess}>
          {busy ? <Spinner data-icon="inline-start" /> : <ShieldAlert data-icon="inline-start" />}
          {enabling ? 'Waiting for permission…' : 'Enable access'}
        </Button>
      ) : probe && probe.kind !== 'insecure' ? (
        <Button size="lg" disabled={busy} onClick={onRetry}>
          {busy ? <Spinner data-icon="inline-start" /> : <CheckCircle2 data-icon="inline-start" />}
          {checking ? 'Checking…' : 'I’ve allowed it — Try again'}
        </Button>
      ) : null}
    </div>
  );
}

function locationReady(probe: HardwareProbe | null): boolean {
  if (!probe) return false;
  if (probe.kind === 'camera') return true;
  if (probe.kind === 'blocked') return !probe.locationDenied;
  return false;
}

function cameraReady(probe: HardwareProbe | null): boolean {
  if (!probe) return false;
  if (probe.kind === 'blocked') return !probe.cameraDenied;
  return false;
}

function ChecklistRow({
  icon: Icon,
  label,
  ok,
  waiting,
  detail,
}: {
  icon: typeof MapPin;
  label: string;
  ok: boolean;
  waiting: boolean;
  detail: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-lg border px-3 py-2.5">
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="flex items-center gap-2 text-sm font-medium">
          {label}
          <span className={cn('text-xs font-normal', ok ? 'text-brand-green' : 'text-muted-foreground')}>
            {waiting ? 'Checking…' : ok ? 'Ready' : 'Needs action'}
          </span>
        </p>
        <p className="text-sm text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}

function locationDetail(probe: HardwareProbe | null): string {
  if (!probe || probe.kind === 'needs-prompt') return 'Not granted yet';
  if (probe.kind === 'camera' && probe.position) return `Ready (${Math.round(probe.position.accuracy)} m)`;
  if (probe.kind === 'blocked' && probe.locationDenied) return 'Blocked for this site';
  if (probe.kind === 'location') return locationIssueCopy(probe.issue);
  if (probe.kind === 'insecure' || probe.kind === 'in-app') return 'Unavailable here';
  if (probe.kind === 'blocked') return 'Ready';
  return 'Needs action';
}

function cameraDetail(probe: HardwareProbe | null): string {
  if (!probe || probe.kind === 'needs-prompt') return 'Not granted yet';
  if (probe.kind === 'blocked' && probe.cameraDenied) return 'Blocked for this site';
  if (probe.kind === 'camera') return cameraIssueCopy(probe.issue);
  if (probe.kind === 'location') return 'Waiting for location';
  if (probe.kind === 'insecure' || probe.kind === 'in-app') return 'Unavailable here';
  if (probe.kind === 'blocked') return 'Ready';
  return 'Needs action';
}

function locationIssueCopy(issue: LocationIssue): string {
  if (issue === 'permission-denied') return 'Blocked for this site';
  if (issue === 'services-off') return 'Phone location is off';
  if (issue === 'timeout') return 'Could not get a GPS fix in time';
  return 'Location is not supported on this device';
}

function cameraIssueCopy(issue: CameraIssue): string {
  if (issue === 'permission-denied') return 'Blocked for this site';
  if (issue === 'in-use') return 'Camera is in use by another app';
  if (issue === 'not-found') return 'No camera was found';
  return 'Camera needs HTTPS';
}

function StepList({
  probe,
  device,
  locationOnly = false,
}: {
  probe: HardwareProbe;
  device: DeviceKind;
  locationOnly?: boolean;
}) {
  const steps = stepsFor(probe, device, locationOnly);
  if (steps.items.length === 0) return null;
  return (
    <Alert variant={probe.kind === 'blocked' ? 'destructive' : 'warning'}>
      <AlertTitle>{steps.title}</AlertTitle>
      <AlertDescription>
        <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5">
          {steps.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </AlertDescription>
    </Alert>
  );
}

function stepsFor(
  probe: HardwareProbe,
  device: DeviceKind,
  locationOnly = false,
): { title: string; items: string[] } {
  if (probe.kind === 'blocked') {
    return {
      title: locationOnly ? 'Allow location for this site' : 'Allow camera and location for this site',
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
    return { title: 'Turn on phone location', items: gpsOffSteps(device, probe.issue === 'timeout') };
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
