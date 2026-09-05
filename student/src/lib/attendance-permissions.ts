export type DeviceKind = 'ios-safari' | 'ios-chrome' | 'android-chrome' | 'in-app' | 'other';

export type PermissionQueryState = 'granted' | 'denied' | 'prompt' | 'unknown';

export type GeoPosition = { latitude: number; longitude: number; accuracy: number };

export type LocationIssue = 'permission-denied' | 'services-off' | 'timeout' | 'unsupported';

export type CameraIssue = 'permission-denied' | 'in-use' | 'not-found' | 'insecure';

export type LocationFixResult =
  { status: 'granted'; position: GeoPosition } | { status: LocationIssue };

export type RearCameraResult =
  { status: 'granted'; cameraId: string | null; usedFront: boolean } | { status: CameraIssue };

export type HardwareProbe =
  | { kind: 'ready'; position: GeoPosition; cameraId: string | null; usedFront: boolean }
  | { kind: 'needs-prompt' }
  | { kind: 'in-app' }
  | { kind: 'insecure' }
  | { kind: 'blocked'; locationDenied: boolean; cameraDenied: boolean }
  | { kind: 'location'; issue: LocationIssue }
  | { kind: 'camera'; issue: CameraIssue; position?: GeoPosition };

const HIGH_ACCURACY_MS = 20_000;
const LOW_ACCURACY_MS = 15_000;
const CAMERA_PROBE_MS = 10_000;

const IN_APP_UA =
  /instagram|fbav|fban|fb_iab|line\/|whatsapp|twitter|tiktok|bytedance|snapchat|micromessenger|discord|telegram|webview|; ?wv\)|version\/4\.0/i;
const REAR_LABEL = /back|rear|environment|world|facing back/i;
const FRONT_LABEL = /front|user|face|selfie|facing front/i;

export function classifyDevice(ua = navigator.userAgent): DeviceKind {
  if (IN_APP_UA.test(ua)) return 'in-app';
  const iOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  if (iOS) return /CriOS|FxiOS|EdgiOS/i.test(ua) ? 'ios-chrome' : 'ios-safari';
  if (android) return 'android-chrome';
  return 'other';
}

export function classifyDevicePlatform(ua = navigator.userAgent): 'ios' | 'android' | 'other' {
  if (
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
    return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

export function isSecureAttendanceContext(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

export async function probeAttendanceHardware(): Promise<HardwareProbe> {
  const blocked = preflightBlock();
  if (blocked) return blocked;

  const locPerm = await queryPermission('geolocation');
  const camPerm = await queryPermission('camera');
  if (locPerm === 'denied' || camPerm === 'denied') {
    return {
      kind: 'blocked',
      locationDenied: locPerm === 'denied',
      cameraDenied: camPerm === 'denied',
    };
  }
  if (locPerm === 'prompt' || camPerm === 'prompt') return { kind: 'needs-prompt' };

  return settleHardware(locPerm, camPerm, false);
}

export async function enableAttendanceAccess(): Promise<HardwareProbe> {
  const blocked = preflightBlock();
  if (blocked) return blocked;
  return settleHardware('unknown', 'unknown', true);
}

/** Location-only probe for check-in sessions (no camera). */
export async function probeLocationOnly(): Promise<HardwareProbe> {
  const blocked = preflightLocationBlock();
  if (blocked) return blocked;

  const locPerm = await queryPermission('geolocation');
  if (locPerm === 'denied') {
    return { kind: 'blocked', locationDenied: true, cameraDenied: false };
  }
  if (locPerm === 'prompt') return { kind: 'needs-prompt' };

  const fix = await requestLocationFix();
  if (fix.status === 'granted') {
    return { kind: 'ready', position: fix.position, cameraId: null, usedFront: false };
  }
  if (fix.status === 'permission-denied') {
    return { kind: 'blocked', locationDenied: true, cameraDenied: false };
  }
  return { kind: 'location', issue: fix.status };
}

export async function enableLocationAccess(): Promise<HardwareProbe> {
  const blocked = preflightLocationBlock();
  if (blocked) return blocked;
  const fix = await requestLocationFix();
  if (fix.status === 'granted') {
    return { kind: 'ready', position: fix.position, cameraId: null, usedFront: false };
  }
  if (fix.status === 'permission-denied') {
    return { kind: 'blocked', locationDenied: true, cameraDenied: false };
  }
  return { kind: 'location', issue: fix.status };
}

export async function requestLocationFix(): Promise<LocationFixResult> {
  if (!navigator.geolocation) return { status: 'unsupported' };
  const high = await watchOnce({
    enableHighAccuracy: true,
    timeout: HIGH_ACCURACY_MS,
    maximumAge: 0,
  });
  if (high.status === 'granted') return high;
  if (high.status === 'permission-denied' || high.status === 'unsupported') return high;
  return watchOnce({ enableHighAccuracy: false, timeout: LOW_ACCURACY_MS, maximumAge: 0 });
}

export async function requestRearCamera(): Promise<RearCameraResult> {
  if (!isSecureAttendanceContext()) return { status: 'insecure' };
  try {
    const opened = await openRearStream();
    const cameraId = opened.cameraId;
    const usedFront = opened.usedFront;
    stopStream(opened.stream);
    return { status: 'granted', cameraId, usedFront };
  } catch (err) {
    return { status: classifyCameraError(err) };
  }
}

export async function rearCameraStartTargets(
  preferredId: string | null,
): Promise<Array<string | MediaTrackConstraints>> {
  const targets: Array<string | MediaTrackConstraints> = [];
  if (preferredId) targets.push(preferredId);
  const rearId = await labeledRearCameraId();
  if (rearId && rearId !== preferredId) targets.push(rearId);
  targets.push({ facingMode: { exact: 'environment' } });
  targets.push({ facingMode: { ideal: 'environment' } });
  return targets;
}

export function classifyCameraError(err: unknown): CameraIssue {
  if (!isSecureAttendanceContext()) return 'insecure';
  const name = err instanceof DOMException ? err.name : '';
  const message = errorText(err);
  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /permission|not allowed|denied/.test(message)
  ) {
    return 'permission-denied';
  }
  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    /in use|trackstart/.test(message)
  ) {
    return 'in-use';
  }
  if (
    name === 'NotFoundError' ||
    name === 'OverconstrainedError' ||
    /no camera|not found|overconstrained/.test(message)
  ) {
    return 'not-found';
  }
  if (name === 'SecurityError' || /https|secure/.test(message)) return 'insecure';
  if (name === 'TimeoutError') return 'not-found';
  if (/cannot open camera/.test(message)) return 'permission-denied';
  return 'not-found';
}

function preflightBlock(): HardwareProbe | null {
  if (classifyDevice() === 'in-app') return { kind: 'in-app' };
  if (!isSecureAttendanceContext()) return { kind: 'insecure' };
  return null;
}

function preflightLocationBlock(): HardwareProbe | null {
  if (classifyDevice() === 'in-app') return { kind: 'in-app' };
  if (typeof window !== 'undefined' && !window.isSecureContext) return { kind: 'insecure' };
  return null;
}

async function settleHardware(
  locPerm: PermissionQueryState,
  camPerm: PermissionQueryState,
  fromUserGesture: boolean,
): Promise<HardwareProbe> {
  const loc = await requestLocationFix();
  if (loc.status === 'permission-denied') {
    if (!fromUserGesture && locPerm !== 'granted') return { kind: 'needs-prompt' };
    return { kind: 'blocked', locationDenied: true, cameraDenied: camPerm === 'denied' };
  }
  if (loc.status !== 'granted') return { kind: 'location', issue: loc.status };

  const cam = await requestRearCamera();
  if (cam.status === 'permission-denied') {
    if (!fromUserGesture && camPerm !== 'granted') return { kind: 'needs-prompt' };
    return { kind: 'blocked', locationDenied: false, cameraDenied: true };
  }
  if (cam.status !== 'granted')
    return { kind: 'camera', issue: cam.status, position: loc.position };

  return {
    kind: 'ready',
    position: loc.position,
    cameraId: cam.cameraId,
    usedFront: cam.usedFront,
  };
}

async function queryPermission(name: 'geolocation' | 'camera'): Promise<PermissionQueryState> {
  if (!navigator.permissions?.query) return 'unknown';
  try {
    const status = await navigator.permissions.query({ name } as PermissionDescriptor);
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt')
      return status.state;
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

function watchOnce(options: PositionOptions): Promise<LocationFixResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: LocationFixResult) => {
      if (settled) return;
      settled = true;
      navigator.geolocation.clearWatch(watchId);
      window.clearTimeout(timer);
      resolve(result);
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        finish({
          status: 'granted',
          position: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          },
        });
      },
      (err) => finish({ status: classifyGeoError(err) }),
      options,
    );

    const timer = window.setTimeout(
      () => finish({ status: 'timeout' }),
      (options.timeout ?? HIGH_ACCURACY_MS) + 1000,
    );
  });
}

function classifyGeoError(err: GeolocationPositionError): LocationIssue {
  if (err.code === err.PERMISSION_DENIED) return 'permission-denied';
  if (err.code === err.TIMEOUT) return 'timeout';
  return 'services-off';
}

async function openRearStream(): Promise<{
  stream: MediaStream;
  cameraId: string | null;
  usedFront: boolean;
}> {
  const attempts = await rearStreamConstraints();
  let lastError: unknown;
  for (const constraints of attempts) {
    try {
      const stream = await withTimeout(
        navigator.mediaDevices.getUserMedia(constraints),
        CAMERA_PROBE_MS,
      );
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings() ?? {};
      if (settings.facingMode === 'user') {
        stopStream(stream);
        lastError = new DOMException('Front camera skipped', 'OverconstrainedError');
        continue;
      }
      return {
        stream,
        cameraId: settings.deviceId ?? deviceIdFromConstraints(constraints),
        usedFront: false,
      };
    } catch (err) {
      lastError = err;
    }
  }

  const frontFallback = await tryFrontIfNoRear(lastError);
  if (frontFallback) return frontFallback;
  throw lastError ?? new DOMException('Cannot open camera', 'NotFoundError');
}

async function rearStreamConstraints(): Promise<MediaStreamConstraints[]> {
  const attempts: MediaStreamConstraints[] = [];
  const rearId = await labeledRearCameraId();
  if (rearId) attempts.push({ video: { deviceId: { exact: rearId } } });
  const unlabeledRear = await unlabeledRearDeviceId();
  if (unlabeledRear && unlabeledRear !== rearId)
    attempts.push({ video: { deviceId: { exact: unlabeledRear } } });
  attempts.push({ video: { facingMode: { exact: 'environment' } } });
  attempts.push({ video: { facingMode: { ideal: 'environment' } } });
  return attempts;
}

async function tryFrontIfNoRear(
  lastError: unknown,
): Promise<{ stream: MediaStream; cameraId: string | null; usedFront: boolean } | null> {
  const devices = await videoDevices();
  const hasRear = devices.some((device) => REAR_LABEL.test(device.label));
  if (hasRear || devices.length > 1) return null;
  try {
    const stream = await withTimeout(
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'user' } } }),
      CAMERA_PROBE_MS,
    );
    const track = stream.getVideoTracks()[0];
    return { stream, cameraId: track?.getSettings().deviceId ?? null, usedFront: true };
  } catch {
    throw lastError ?? new DOMException('Cannot open camera', 'NotFoundError');
  }
}

async function labeledRearCameraId(): Promise<string | null> {
  const devices = await videoDevices();
  return (
    devices.find((device) => REAR_LABEL.test(device.label) && !FRONT_LABEL.test(device.label))
      ?.deviceId ?? null
  );
}

async function unlabeledRearDeviceId(): Promise<string | null> {
  const devices = await videoDevices();
  if (devices.some((device) => REAR_LABEL.test(device.label) || FRONT_LABEL.test(device.label)))
    return null;
  if (devices.length > 1) return devices[devices.length - 1]?.deviceId ?? null;
  return null;
}

async function videoDevices(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((device) => device.kind === 'videoinput' && device.deviceId);
  } catch {
    return [];
  }
}

function deviceIdFromConstraints(constraints: MediaStreamConstraints): string | null {
  const video = constraints.video;
  if (!video || typeof video === 'boolean') return null;
  const deviceId = video.deviceId;
  if (typeof deviceId === 'string') return deviceId;
  if (deviceId && typeof deviceId === 'object' && 'exact' in deviceId) {
    const exact = deviceId.exact;
    return typeof exact === 'string' ? exact : null;
  }
  return null;
}

function stopStream(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new DOMException('Camera timed out', 'TimeoutError')),
      ms,
    );
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message.toLowerCase();
  return String(err).toLowerCase();
}
