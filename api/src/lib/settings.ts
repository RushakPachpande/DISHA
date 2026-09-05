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
  studentIndividualLeaderboardEnabled: boolean;
  studentIndividualTodayEnabled: boolean;
  studentIndividualOverallEnabled: boolean;
  studentGroupLeaderboardEnabled: boolean;
  studentGroupTodayEnabled: boolean;
  studentGroupOverallEnabled: boolean;
  nonAdminLoginsFrozen: boolean;
  /** Master gate: both this and the role toggle must be ON for multi-device. */
  multiDeviceMaster: boolean;
  multiDeviceStudent: boolean;
  multiDeviceMentor: boolean;
  multiDeviceAdmin: boolean;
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
  studentIndividualLeaderboardEnabled: true,
  studentIndividualTodayEnabled: true,
  studentIndividualOverallEnabled: true,
  studentGroupLeaderboardEnabled: true,
  studentGroupTodayEnabled: true,
  studentGroupOverallEnabled: true,
  nonAdminLoginsFrozen: false,
  multiDeviceMaster: false,
  multiDeviceStudent: false,
  multiDeviceMentor: false,
  multiDeviceAdmin: false,
  inductionStartDate: null,
  inductionEndDate: null,
};

export type StudentLeaderboardFeatures = {
  leaderboardEnabled: boolean;
  individualLeaderboardEnabled: boolean;
  individualTodayEnabled: boolean;
  individualOverallEnabled: boolean;
  groupLeaderboardEnabled: boolean;
  groupTodayEnabled: boolean;
  groupOverallEnabled: boolean;
};

export function studentLeaderboardFeatures(settings: AppSettings): StudentLeaderboardFeatures {
  return {
    leaderboardEnabled: settings.studentLeaderboardEnabled,
    individualLeaderboardEnabled: settings.studentIndividualLeaderboardEnabled,
    individualTodayEnabled: settings.studentIndividualTodayEnabled,
    individualOverallEnabled: settings.studentIndividualOverallEnabled,
    groupLeaderboardEnabled: settings.studentGroupLeaderboardEnabled,
    groupTodayEnabled: settings.studentGroupTodayEnabled,
    groupOverallEnabled: settings.studentGroupOverallEnabled,
  };
}

/** Normalize leaderboard toggles with two-way cascade rules. */
export function cascadeLeaderboardSettings(
  patch: Partial<AppSettings>,
  current: AppSettings,
): Partial<AppSettings> {
  const next: AppSettings = { ...current, ...patch };

  if (patch.studentIndividualLeaderboardEnabled === false) {
    next.studentIndividualTodayEnabled = false;
    next.studentIndividualOverallEnabled = false;
  }
  if (patch.studentGroupLeaderboardEnabled === false) {
    next.studentGroupTodayEnabled = false;
    next.studentGroupOverallEnabled = false;
  }

  if (
    patch.studentIndividualTodayEnabled === false ||
    patch.studentIndividualOverallEnabled === false ||
    patch.studentIndividualTodayEnabled === true ||
    patch.studentIndividualOverallEnabled === true
  ) {
    if (!next.studentIndividualTodayEnabled && !next.studentIndividualOverallEnabled) {
      next.studentIndividualLeaderboardEnabled = false;
    }
  }
  if (
    patch.studentGroupTodayEnabled === false ||
    patch.studentGroupOverallEnabled === false ||
    patch.studentGroupTodayEnabled === true ||
    patch.studentGroupOverallEnabled === true
  ) {
    if (!next.studentGroupTodayEnabled && !next.studentGroupOverallEnabled) {
      next.studentGroupLeaderboardEnabled = false;
    }
  }

  if (patch.studentIndividualLeaderboardEnabled === true) {
    if (!next.studentIndividualTodayEnabled && !next.studentIndividualOverallEnabled) {
      next.studentIndividualTodayEnabled = true;
      next.studentIndividualOverallEnabled = true;
    }
  }
  if (patch.studentGroupLeaderboardEnabled === true) {
    if (!next.studentGroupTodayEnabled && !next.studentGroupOverallEnabled) {
      next.studentGroupTodayEnabled = true;
      next.studentGroupOverallEnabled = true;
    }
  }

  const result: Partial<AppSettings> = {};
  const keys: (keyof AppSettings)[] = [
    'studentLeaderboardEnabled',
    'studentIndividualLeaderboardEnabled',
    'studentIndividualTodayEnabled',
    'studentIndividualOverallEnabled',
    'studentGroupLeaderboardEnabled',
    'studentGroupTodayEnabled',
    'studentGroupOverallEnabled',
  ];
  for (const key of keys) {
    if (patch[key] !== undefined || next[key] !== current[key]) {
      (result as Record<string, unknown>)[key] = next[key];
    }
  }
  for (const [key, value] of Object.entries(patch) as [
    keyof AppSettings,
    AppSettings[keyof AppSettings],
  ][]) {
    if (!keys.includes(key as (typeof keys)[number])) {
      (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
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

/** Min start / max end across courses for multi-program date clamping. */
export async function loadUnionProgramWindow(courseIds: string[]): Promise<ProgramWindow> {
  if (courseIds.length === 0) return { start: null, end: null };
  if (courseIds.length === 1) return loadProgramWindow(courseIds[0]!);
  const windows = await Promise.all(courseIds.map((id) => loadProgramWindow(id)));
  const starts = windows.map((w) => w.start).filter((s): s is string => s != null);
  const ends = windows.map((w) => w.end).filter((e): e is string => e != null);
  if (starts.length === 0 || ends.length === 0) return { start: null, end: null };
  starts.sort();
  ends.sort();
  return { start: starts[0]!, end: ends[ends.length - 1]! };
}

function policySourceType(value: unknown): PolicySourceType {
  return value === 'URL' ? 'URL' : 'FILE';
}

function mapSettingsRows(map: Record<string, unknown>): AppSettings {
  const studentLeaderboardEnabled = Boolean(
    map.studentLeaderboardEnabled ?? DEFAULT_SETTINGS.studentLeaderboardEnabled,
  );
  const studentGroupLeaderboardEnabled = Boolean(
    map.studentGroupLeaderboardEnabled ?? DEFAULT_SETTINGS.studentGroupLeaderboardEnabled,
  );
  return {
    chairmanVideoEnabled: Boolean(
      map.chairmanVideoEnabled ?? DEFAULT_SETTINGS.chairmanVideoEnabled,
    ),
    genericFallbackEnabled: Boolean(
      map.genericFallbackEnabled ?? DEFAULT_SETTINGS.genericFallbackEnabled,
    ),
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
    registrationPolicyLabel: String(
      map.registrationPolicyLabel || DEFAULT_SETTINGS.registrationPolicyLabel,
    ),
    registrationPolicyMessage: nullableSetting(map.registrationPolicyMessage),
    registrationPolicySourceType: policySourceType(map.registrationPolicySourceType),
    registrationPolicySourceUrl: nullableSetting(map.registrationPolicySourceUrl),
    studentLeaderboardEnabled,
    studentIndividualLeaderboardEnabled: Boolean(
      map.studentIndividualLeaderboardEnabled ??
      DEFAULT_SETTINGS.studentIndividualLeaderboardEnabled,
    ),
    studentIndividualTodayEnabled: Boolean(
      map.studentIndividualTodayEnabled ?? DEFAULT_SETTINGS.studentIndividualTodayEnabled,
    ),
    studentIndividualOverallEnabled: Boolean(
      map.studentIndividualOverallEnabled ?? DEFAULT_SETTINGS.studentIndividualOverallEnabled,
    ),
    studentGroupLeaderboardEnabled,
    studentGroupTodayEnabled: Boolean(
      map.studentGroupTodayEnabled ?? DEFAULT_SETTINGS.studentGroupTodayEnabled,
    ),
    studentGroupOverallEnabled: Boolean(
      map.studentGroupOverallEnabled ?? DEFAULT_SETTINGS.studentGroupOverallEnabled,
    ),
    nonAdminLoginsFrozen: Boolean(
      map.nonAdminLoginsFrozen ?? DEFAULT_SETTINGS.nonAdminLoginsFrozen,
    ),
    multiDeviceMaster: Boolean(map.multiDeviceMaster ?? DEFAULT_SETTINGS.multiDeviceMaster),
    multiDeviceStudent: Boolean(map.multiDeviceStudent ?? DEFAULT_SETTINGS.multiDeviceStudent),
    multiDeviceMentor: Boolean(map.multiDeviceMentor ?? DEFAULT_SETTINGS.multiDeviceMentor),
    multiDeviceAdmin: Boolean(map.multiDeviceAdmin ?? DEFAULT_SETTINGS.multiDeviceAdmin),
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
  const current = await getSettings(courseId);
  const normalized = cascadeLeaderboardSettings(patch, current);
  const entries = Object.entries(normalized) as [
    keyof AppSettings,
    AppSettings[keyof AppSettings],
  ][];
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
