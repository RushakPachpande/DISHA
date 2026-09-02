import { AppError } from './errors.js';
import { prisma } from './prisma.js';

export type PolicySourceType = 'FILE' | 'URL';

export type AppSettings = {
  chairmanVideoEnabled: boolean;
  genericFallbackEnabled: boolean;
  genericVideoFilename: string;
  defaultGroupCapacity: number;
  attendanceLocationEnabled: boolean;
  campusLatitude: number;
  campusLongitude: number;
  geofenceRadiusMeters: number;
  registrationPolicyEnabled: boolean;
  registrationPolicyFilename: string | null;
  registrationPolicyLabel: string;
  registrationPolicyMessage: string | null;
  registrationPolicySourceType: PolicySourceType;
  registrationPolicySourceUrl: string | null;
  studentLeaderboardEnabled: boolean;
  studentGroupLeaderboardEnabled: boolean;
  nonAdminLoginsFrozen: boolean;
  inductionStartDate: string | null;
  inductionEndDate: string | null;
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
  registrationPolicyEnabled: false,
  registrationPolicyFilename: null,
  registrationPolicyLabel: 'Terms & Conditions',
  registrationPolicyMessage: 'I have read and agree to the Terms & Conditions',
  registrationPolicySourceType: 'FILE',
  registrationPolicySourceUrl: null,
  studentLeaderboardEnabled: true,
  studentGroupLeaderboardEnabled: true,
  nonAdminLoginsFrozen: false,
  inductionStartDate: null,
  inductionEndDate: null,
};

export type StudentLeaderboardFeatures = {
  leaderboardEnabled: boolean;
  groupLeaderboardEnabled: boolean;
};

export function studentLeaderboardFeatures(settings: AppSettings): StudentLeaderboardFeatures {
  return {
    leaderboardEnabled: settings.studentLeaderboardEnabled,
    groupLeaderboardEnabled: settings.studentGroupLeaderboardEnabled,
  };
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function nullableSetting(value: unknown): string | null {
  if (value == null || value === '') return null;
  return String(value);
}

function ymdSetting(value: unknown): string | null {
  const raw = nullableSetting(value);
  if (!raw || !YMD.test(raw)) return null;
  return raw;
}

export type ProgramWindow = { start: string | null; end: string | null };

export async function loadProgramWindow(courseId: string): Promise<ProgramWindow> {
  const settings = await getSettings(courseId);
  return { start: settings.inductionStartDate, end: settings.inductionEndDate };
}

function policySourceType(value: unknown): PolicySourceType {
  return value === 'URL' ? 'URL' : 'FILE';
}

function mapSettingsRows(map: Record<string, unknown>): AppSettings {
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
    registrationPolicyEnabled: Boolean(
      map.registrationPolicyEnabled ?? DEFAULT_SETTINGS.registrationPolicyEnabled,
    ),
    registrationPolicyFilename: nullableSetting(map.registrationPolicyFilename),
    registrationPolicyLabel:
      String(map.registrationPolicyLabel || DEFAULT_SETTINGS.registrationPolicyLabel),
    registrationPolicyMessage: nullableSetting(map.registrationPolicyMessage),
    registrationPolicySourceType: policySourceType(map.registrationPolicySourceType),
    registrationPolicySourceUrl: nullableSetting(map.registrationPolicySourceUrl),
    studentLeaderboardEnabled: Boolean(
      map.studentLeaderboardEnabled ?? DEFAULT_SETTINGS.studentLeaderboardEnabled,
    ),
    studentGroupLeaderboardEnabled: Boolean(
      map.studentGroupLeaderboardEnabled ?? DEFAULT_SETTINGS.studentGroupLeaderboardEnabled,
    ),
    nonAdminLoginsFrozen: Boolean(map.nonAdminLoginsFrozen ?? DEFAULT_SETTINGS.nonAdminLoginsFrozen),
    inductionStartDate: ymdSetting(map.inductionStartDate),
    inductionEndDate: ymdSetting(map.inductionEndDate),
  };
}

async function loadCourseSettingsMap(courseId: string): Promise<Record<string, unknown>> {
  const rows = await prisma.courseProgramSetting.findMany({ where: { courseId } });
  if (rows.length > 0) {
    return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
  }
  const legacy = await prisma.systemSetting.findMany();
  return Object.fromEntries(legacy.map((r) => [r.key, r.value])) as Record<string, unknown>;
}

export async function getSettings(courseId: string): Promise<AppSettings> {
  const map = await loadCourseSettingsMap(courseId);
  return mapSettingsRows(map);
}

export async function upsertSettings(courseId: string, patch: Partial<AppSettings>) {
  const entries = Object.entries(patch) as [keyof AppSettings, AppSettings[keyof AppSettings]][];
  for (const [key, value] of entries) {
    if (value === undefined) continue;
    const jsonValue = value === null ? '' : value;
    await prisma.courseProgramSetting.upsert({
      where: { courseId_key: { courseId, key } },
      create: { courseId, key, value: jsonValue },
      update: { value: jsonValue },
    });
  }
  return getSettings(courseId);
}

export async function seedDefaultSettings(courseId: string) {
  const current = await getSettings(courseId);
  await upsertSettings(courseId, current);
}

export async function upsertInductionWindow(
  courseId: string,
  start: string | null,
  end: string | null,
) {
  if ((start && !end) || (!start && end)) {
    throw new AppError(400, 'Set both induction start and end dates, or clear both.');
  }
  if (start && end && start > end) {
    throw new AppError(400, 'Induction start date must be on or before end date.');
  }
  await upsertSettings(courseId, { inductionStartDate: start, inductionEndDate: end });
  return loadProgramWindow(courseId);
}

export async function assertNonAdminLoginsAllowed(courseId: string) {
  const settings = await getSettings(courseId);
  if (settings.nonAdminLoginsFrozen) {
    throw new AppError(
      403,
      'Logins are temporarily frozen. Please contact the administrator.',
      'LOGINS_FROZEN',
    );
  }
}
