import { AppError } from './errors.js';
import { getSettings } from './settings.js';

const EARTH_RADIUS_M = 6_371_000;

function toRad(deg: number) {
  return (deg * Math.PI) / 180;
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export async function assertWithinCampusGeofence(
  courseId: string,
  input: { latitude: number; longitude: number },
) {
  const { latitude, longitude } = input;
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new AppError(400, 'Valid location coordinates are required.', 'LOCATION_REQUIRED');
  }

  const settings = await getSettings(courseId);
  const distanceMeters = haversineMeters(
    settings.campusLatitude,
    settings.campusLongitude,
    latitude,
    longitude,
  );
  if (distanceMeters > settings.geofenceRadiusMeters) {
    throw new AppError(
      400,
      `You are outside the allowed campus area (${Math.round(distanceMeters)} m). Move closer and try again.`,
      'OUTSIDE_GEOFENCE',
      { distanceMeters: Math.round(distanceMeters), radiusMeters: settings.geofenceRadiusMeters },
    );
  }
  return { distanceMeters, radiusMeters: settings.geofenceRadiusMeters };
}
