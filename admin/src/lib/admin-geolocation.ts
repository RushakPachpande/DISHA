export type AdminGeoPosition = { latitude: number; longitude: number; accuracy: number };

export type AdminLocationResult =
  | { status: 'granted'; position: AdminGeoPosition }
  | { status: 'permission-denied' | 'services-off' | 'timeout' | 'unsupported' | 'insecure' };

const HIGH_ACCURACY_MS = 20_000;
const LOW_ACCURACY_MS = 15_000;

function classifyGeoError(err: unknown): Exclude<AdminLocationResult['status'], 'granted'> {
  if (typeof window !== 'undefined' && !window.isSecureContext) return 'insecure';
  if (!navigator.geolocation) return 'unsupported';
  const code =
    err && typeof err === 'object' && 'code' in err
      ? Number((err as GeolocationPositionError).code)
      : NaN;
  if (code === 1) return 'permission-denied';
  if (code === 2) return 'services-off';
  if (code === 3) return 'timeout';
  const message = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  if (/permission|denied|not allowed/.test(message)) return 'permission-denied';
  if (/unavailable|disabled/.test(message)) return 'services-off';
  if (/timeout/.test(message)) return 'timeout';
  return 'timeout';
}

function watchOnce(options: PositionOptions): Promise<AdminLocationResult> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({ status: 'unsupported' });
      return;
    }
    const timer = window.setTimeout(
      () => resolve({ status: 'timeout' }),
      options.timeout ?? HIGH_ACCURACY_MS,
    );
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        window.clearTimeout(timer);
        resolve({
          status: 'granted',
          position: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          },
        });
      },
      (err) => {
        window.clearTimeout(timer);
        resolve({ status: classifyGeoError(err) });
      },
      options,
    );
  });
}

/** Progressive location request for admin Settings — retries with lower accuracy if needed. */
export async function requestAdminLocationFix(): Promise<AdminLocationResult> {
  if (typeof window !== 'undefined' && !window.isSecureContext) return { status: 'insecure' };
  if (!navigator.geolocation) return { status: 'unsupported' };
  const high = await watchOnce({
    enableHighAccuracy: true,
    timeout: HIGH_ACCURACY_MS,
    maximumAge: 0,
  });
  if (high.status === 'granted') return high;
  if (
    high.status === 'permission-denied' ||
    high.status === 'unsupported' ||
    high.status === 'insecure'
  ) {
    return high;
  }
  return watchOnce({ enableHighAccuracy: false, timeout: LOW_ACCURACY_MS, maximumAge: 0 });
}

export function adminLocationErrorMessage(
  status: Exclude<AdminLocationResult['status'], 'granted'>,
): string {
  if (status === 'permission-denied') {
    return 'Location is blocked for this site. Allow location in the browser, then try again.';
  }
  if (status === 'insecure') {
    return 'Location requires HTTPS (or localhost). Open the admin app on a secure URL.';
  }
  if (status === 'unsupported') return 'This device or browser does not support location.';
  if (status === 'services-off') return 'Turn on device location services, then try again.';
  return 'Could not get a GPS fix in time. Move near a window and try again.';
}
