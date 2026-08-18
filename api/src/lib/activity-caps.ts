import { ActivityType } from '../generated/prisma/client.js';

export function activityHasIndividual(type: ActivityType) {
  return type === 'individual' || type === 'both';
}

export function activityHasGroup(type: ActivityType) {
  return type === 'group' || type === 'both';
}

export function individualMax(activity: {
  maxMarks: number;
  maxIndividualMarks: number | null;
}) {
  return activity.maxIndividualMarks ?? activity.maxMarks;
}

export function groupMax(activity: {
  maxMarks: number;
  maxGroupMarks: number | null;
}) {
  return activity.maxGroupMarks ?? activity.maxMarks;
}

export function resolveActivityCaps(input: {
  type: ActivityType;
  maxMarks?: number;
  maxIndividualMarks?: number | null;
  maxGroupMarks?: number | null;
}) {
  if (input.type === 'individual') {
    const max = input.maxIndividualMarks ?? input.maxMarks;
    if (max == null) throw new Error('Maximum individual marks are required');
    return { maxMarks: max, maxIndividualMarks: max, maxGroupMarks: null as number | null };
  }
  if (input.type === 'group') {
    const max = input.maxGroupMarks ?? input.maxMarks;
    if (max == null) throw new Error('Maximum group marks are required');
    return { maxMarks: max, maxIndividualMarks: null as number | null, maxGroupMarks: max };
  }
  const individual = input.maxIndividualMarks;
  const group = input.maxGroupMarks;
  if (individual == null) throw new Error('Maximum individual marks are required');
  if (group == null) throw new Error('Maximum group marks are required');
  return { maxMarks: individual, maxIndividualMarks: individual, maxGroupMarks: group };
}
