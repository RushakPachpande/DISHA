import { prisma } from './prisma.js';
import { istDayBounds } from './ist-date.js';

export function reflectionWindow(row: { startsAt: Date; endsAt: Date }, now = new Date()) {
  if (now < row.startsAt) return 'upcoming' as const;
  if (now <= row.endsAt) return 'live' as const;
  return 'ended' as const;
}

/** Today's published or closed reflection for the student home dashboard. */
export async function resolveStudentTodayReflectionId(courseId: string) {
  const { start, end } = istDayBounds();
  const row = await prisma.reflection.findFirst({
    where: {
      courseId,
      status: { in: ['published', 'closed'] },
      scheduledDate: { gte: start, lt: end },
    },
    orderBy: { startsAt: 'desc' },
  });
  return row?.id ?? null;
}
