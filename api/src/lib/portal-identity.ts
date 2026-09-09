import { AdminRole } from '../generated/prisma/client.js';
import { AppError } from './errors.js';
import { prisma } from './prisma.js';
import type { PortalActor } from './portal-actor.js';

export type PortalRole = Extract<
  AdminRole,
  'admin' | 'super_admin' | 'mentor' | 'hod' | 'chairman'
>;

export type PortalIdentityKind = 'admin' | 'mentor' | 'hod' | 'chairman';

export type PortalAuthRow = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: PortalRole;
  kind: PortalIdentityKind;
  groupId: string | null;
  courseId: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  sessionVersion: number;
  group: { name: string; code: string; courseId: string | null } | null;
  course: { id: string; name: string; collegeId: string; college: { name: string } | null } | null;
};

const courseSelect = {
  id: true,
  name: true,
  collegeId: true,
  college: { select: { name: true } },
} as const;

function mapAdmin(row: {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: AdminRole;
  courseId: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  sessionVersion: number;
  course: {
    id: string;
    name: string;
    collegeId: string;
    college: { name: string } | null;
  } | null;
}): PortalAuthRow {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.passwordHash,
    role: row.role as PortalRole,
    kind: 'admin',
    groupId: null,
    courseId: row.courseId,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    sessionVersion: row.sessionVersion,
    group: null,
    course: row.course,
  };
}

function mapMentor(row: {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  groupId: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  sessionVersion: number;
  group: {
    name: string;
    code: string;
    courseId: string | null;
    course: {
      id: string;
      name: string;
      collegeId: string;
      college: { name: string } | null;
    } | null;
  } | null;
}): PortalAuthRow {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.passwordHash,
    role: 'mentor',
    kind: 'mentor',
    groupId: row.groupId,
    courseId: row.group?.courseId ?? null,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    sessionVersion: row.sessionVersion,
    group: row.group
      ? { name: row.group.name, code: row.group.code, courseId: row.group.courseId }
      : null,
    course: row.group?.course ?? null,
  };
}

function mapHod(row: {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  courseId: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  sessionVersion: number;
  course: {
    id: string;
    name: string;
    collegeId: string;
    college: { name: string } | null;
  } | null;
}): PortalAuthRow {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.passwordHash,
    role: 'hod',
    kind: 'hod',
    groupId: null,
    courseId: row.courseId,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    sessionVersion: row.sessionVersion,
    group: null,
    course: row.course,
  };
}

function mapChairman(row: {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  isActive: boolean;
  mustChangePassword: boolean;
  sessionVersion: number;
}): PortalAuthRow {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.passwordHash,
    role: 'chairman',
    kind: 'chairman',
    groupId: null,
    courseId: null,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    sessionVersion: row.sessionVersion,
    group: null,
    course: null,
  };
}

export function portalActorFromIdentity(user: PortalAuthRow): PortalActor {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    groupId: user.groupId,
    groupName: user.group?.name ?? null,
    groupCode: user.group?.code ?? null,
    courseId: user.courseId,
    collegeId: user.course?.collegeId ?? null,
    courseName: user.course?.name ?? null,
    collegeName: user.course?.college?.name ?? null,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
  };
}

export async function findAdminByEmail(email: string): Promise<PortalAuthRow | null> {
  const row = await prisma.adminUser.findUnique({
    where: { email },
    include: { course: { select: courseSelect } },
  });
  return row ? mapAdmin(row) : null;
}

export async function findMentorByEmail(email: string): Promise<PortalAuthRow | null> {
  const row = await prisma.mentorUser.findUnique({
    where: { email },
    include: {
      group: {
        select: {
          name: true,
          code: true,
          courseId: true,
          course: { select: courseSelect },
        },
      },
    },
  });
  return row ? mapMentor(row) : null;
}

export async function findHodByEmail(email: string): Promise<PortalAuthRow | null> {
  const row = await prisma.hodUser.findUnique({
    where: { email },
    include: { course: { select: courseSelect } },
  });
  return row ? mapHod(row) : null;
}

export async function findChairmanByEmail(email: string): Promise<PortalAuthRow | null> {
  const row = await prisma.chairmanUser.findUnique({ where: { email } });
  return row ? mapChairman(row) : null;
}

/** Portal login (admin app): admin, chairman, hod — not mentors. */
export async function findPortalLoginByEmail(email: string): Promise<PortalAuthRow | null> {
  const admin = await findAdminByEmail(email);
  if (admin) return admin;
  const chairman = await findChairmanByEmail(email);
  if (chairman) return chairman;
  return findHodByEmail(email);
}

export async function findPortalUserById(
  id: string,
  roleHint?: PortalRole | string | null,
): Promise<PortalAuthRow | null> {
  if (roleHint === 'mentor') {
    return findMentorById(id);
  }
  if (roleHint === 'hod') {
    return findHodById(id);
  }
  if (roleHint === 'chairman') {
    return findChairmanById(id);
  }
  if (roleHint === 'admin' || roleHint === 'super_admin') {
    return findAdminById(id);
  }

  const admin = await findAdminById(id);
  if (admin) return admin;
  const mentor = await findMentorById(id);
  if (mentor) return mentor;
  const hod = await findHodById(id);
  if (hod) return hod;
  return findChairmanById(id);
}

export async function findAdminById(id: string): Promise<PortalAuthRow | null> {
  const row = await prisma.adminUser.findUnique({
    where: { id },
    include: { course: { select: courseSelect } },
  });
  return row ? mapAdmin(row) : null;
}

export async function findMentorById(id: string): Promise<PortalAuthRow | null> {
  const row = await prisma.mentorUser.findUnique({
    where: { id },
    include: {
      group: {
        select: {
          name: true,
          code: true,
          courseId: true,
          course: { select: courseSelect },
        },
      },
    },
  });
  return row ? mapMentor(row) : null;
}

export async function findHodById(id: string): Promise<PortalAuthRow | null> {
  const row = await prisma.hodUser.findUnique({
    where: { id },
    include: { course: { select: courseSelect } },
  });
  return row ? mapHod(row) : null;
}

export async function findChairmanById(id: string): Promise<PortalAuthRow | null> {
  const row = await prisma.chairmanUser.findUnique({ where: { id } });
  return row ? mapChairman(row) : null;
}

export type EmailExclude = {
  table: 'student' | PortalIdentityKind;
  id: string;
};

/** Reject if login email is taken on any identity table (students + portal roles). */
export async function assertEmailAvailable(email: string, exclude?: EmailExclude) {
  const [student, admin, mentor, hod, chairman] = await Promise.all([
    prisma.student.findUnique({ where: { email }, select: { id: true } }),
    prisma.adminUser.findUnique({ where: { email }, select: { id: true } }),
    prisma.mentorUser.findUnique({ where: { email }, select: { id: true } }),
    prisma.hodUser.findUnique({ where: { email }, select: { id: true } }),
    prisma.chairmanUser.findUnique({ where: { email }, select: { id: true } }),
  ]);

  const hits: Array<{ table: EmailExclude['table']; id: string }> = [];
  if (student) hits.push({ table: 'student', id: student.id });
  if (admin) hits.push({ table: 'admin', id: admin.id });
  if (mentor) hits.push({ table: 'mentor', id: mentor.id });
  if (hod) hits.push({ table: 'hod', id: hod.id });
  if (chairman) hits.push({ table: 'chairman', id: chairman.id });

  const conflicting = hits.filter(
    (h) => !(exclude && h.table === exclude.table && h.id === exclude.id),
  );
  if (conflicting.length > 0) {
    throw new AppError(409, 'An account with this email already exists', 'DUPLICATE_EMAIL');
  }
}

export function sessionSubjectForKind(kind: PortalIdentityKind, id: string) {
  if (kind === 'admin') return { adminUserId: id };
  if (kind === 'mentor') return { mentorUserId: id };
  if (kind === 'hod') return { hodUserId: id };
  return { chairmanUserId: id };
}

export function sessionMatchesSubject(
  session: {
    adminUserId: string | null;
    mentorUserId: string | null;
    hodUserId: string | null;
    chairmanUserId: string | null;
    studentId?: string | null;
  },
  user: { id: string; kind: PortalIdentityKind },
): boolean {
  if (user.kind === 'admin') return session.adminUserId === user.id;
  if (user.kind === 'mentor') return session.mentorUserId === user.id;
  if (user.kind === 'hod') return session.hodUserId === user.id;
  return session.chairmanUserId === user.id;
}

export async function bumpPortalSessionVersion(kind: PortalIdentityKind, id: string) {
  if (kind === 'admin') {
    return prisma.adminUser
      .update({
        where: { id },
        data: { sessionVersion: { increment: 1 } },
        include: { course: { select: courseSelect } },
      })
      .then(mapAdmin);
  }
  if (kind === 'mentor') {
    return prisma.mentorUser
      .update({
        where: { id },
        data: { sessionVersion: { increment: 1 } },
        include: {
          group: {
            select: {
              name: true,
              code: true,
              courseId: true,
              course: { select: courseSelect },
            },
          },
        },
      })
      .then(mapMentor);
  }
  if (kind === 'hod') {
    return prisma.hodUser
      .update({
        where: { id },
        data: { sessionVersion: { increment: 1 } },
        include: { course: { select: courseSelect } },
      })
      .then(mapHod);
  }
  return prisma.chairmanUser
    .update({
      where: { id },
      data: { sessionVersion: { increment: 1 } },
    })
    .then(mapChairman);
}

export async function updatePortalLastLogin(
  kind: PortalIdentityKind,
  id: string,
  data: { lastLoginAt: Date; sessionVersion?: { increment: number } },
): Promise<PortalAuthRow> {
  if (kind === 'admin') {
    const row = await prisma.adminUser.update({
      where: { id },
      data,
      include: { course: { select: courseSelect } },
    });
    return mapAdmin(row);
  }
  if (kind === 'mentor') {
    const row = await prisma.mentorUser.update({
      where: { id },
      data,
      include: {
        group: {
          select: {
            name: true,
            code: true,
            courseId: true,
            course: { select: courseSelect },
          },
        },
      },
    });
    return mapMentor(row);
  }
  if (kind === 'hod') {
    const row = await prisma.hodUser.update({
      where: { id },
      data,
      include: { course: { select: courseSelect } },
    });
    return mapHod(row);
  }
  const row = await prisma.chairmanUser.update({
    where: { id },
    data,
  });
  return mapChairman(row);
}

export async function updatePortalPassword(
  kind: PortalIdentityKind,
  id: string,
  passwordHash: string,
  extra?: { mustChangePassword?: boolean },
): Promise<PortalAuthRow> {
  const data = {
    passwordHash,
    mustChangePassword: extra?.mustChangePassword ?? false,
    sessionVersion: { increment: 1 as const },
  };
  if (kind === 'admin') {
    const row = await prisma.adminUser.update({
      where: { id },
      data,
      include: { course: { select: courseSelect } },
    });
    return mapAdmin(row);
  }
  if (kind === 'mentor') {
    const row = await prisma.mentorUser.update({
      where: { id },
      data,
      include: {
        group: {
          select: {
            name: true,
            code: true,
            courseId: true,
            course: { select: courseSelect },
          },
        },
      },
    });
    return mapMentor(row);
  }
  if (kind === 'hod') {
    const row = await prisma.hodUser.update({
      where: { id },
      data,
      include: { course: { select: courseSelect } },
    });
    return mapHod(row);
  }
  const row = await prisma.chairmanUser.update({
    where: { id },
    data,
  });
  return mapChairman(row);
}

export function kindFromRole(role: string): PortalIdentityKind {
  if (role === 'mentor') return 'mentor';
  if (role === 'hod') return 'hod';
  if (role === 'chairman') return 'chairman';
  return 'admin';
}
