import { prisma } from './prisma.js';

export type AppSettings = {
  chairmanVideoEnabled: boolean;
  genericFallbackEnabled: boolean;
  genericVideoFilename: string;
  defaultGroupCapacity: number;
  attendanceLocationEnabled: boolean;
  campusLatitude: number;
  campusLongitude: number;
  geofenceRadiusMeters: number;
};

export const DEFAULT_SETTINGS: AppSettings = {
  chairmanVideoEnabled: true,
  genericFallbackEnabled: true,
  genericVideoFilename: 'generic.mp4',
  defaultGroupCapacity: 8,
  attendanceLocationEnabled: true,
  campusLatitude: 18.6298,
  campusLongitude: 73.7997,
  geofenceRadiusMeters: 150,
};

export async function getSettings(): Promise<AppSettings> {
  const rows = await prisma.systemSetting.findMany();
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
  return {
    chairmanVideoEnabled: Boolean(map.chairmanVideoEnabled ?? DEFAULT_SETTINGS.chairmanVideoEnabled),
    genericFallbackEnabled: Boolean(map.genericFallbackEnabled ?? DEFAULT_SETTINGS.genericFallbackEnabled),
    genericVideoFilename: String(map.genericVideoFilename ?? DEFAULT_SETTINGS.genericVideoFilename),
    defaultGroupCapacity: Number(map.defaultGroupCapacity ?? DEFAULT_SETTINGS.defaultGroupCapacity),
    attendanceLocationEnabled: Boolean(
      map.attendanceLocationEnabled ?? DEFAULT_SETTINGS.attendanceLocationEnabled,
    ),
    campusLatitude: Number(map.campusLatitude ?? DEFAULT_SETTINGS.campusLatitude),
    campusLongitude: Number(map.campusLongitude ?? DEFAULT_SETTINGS.campusLongitude),
    geofenceRadiusMeters: Number(map.geofenceRadiusMeters ?? DEFAULT_SETTINGS.geofenceRadiusMeters),
  };
}

export async function upsertSettings(patch: Partial<AppSettings>) {
  const entries = Object.entries(patch) as [keyof AppSettings, AppSettings[keyof AppSettings]][];
  for (const [key, value] of entries) {
    if (value === undefined) continue;
    await prisma.systemSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }
  return getSettings();
}

export async function seedDefaultSettings() {
  const current = await getSettings();
  await upsertSettings(current);
}
