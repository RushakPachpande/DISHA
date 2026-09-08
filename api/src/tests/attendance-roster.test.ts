import assert from 'node:assert/strict';
import { test } from 'node:test';
import { courseRosterAsOfSessionDate } from '../lib/attendance.js';
import { istDateOnly, istInstantBounds } from '../lib/ist-date.js';

test('course roster includes students registered on the session day', () => {
  const sessionDate = istDateOnly('2026-09-08');
  const where = courseRosterAsOfSessionDate('course-1', sessionDate);
  const dayEnd = istInstantBounds('2026-09-08').end;
  assert.equal(where.courseId, 'course-1');
  assert.equal(where.isGhost, false);
  assert.ok(where.createdAt?.lt instanceof Date);
  assert.equal(where.createdAt.lt.getTime(), dayEnd.getTime());
});

test('same-day registrant is before roster cutoff', () => {
  const sessionDate = istDateOnly('2026-09-08');
  const { createdAt } = courseRosterAsOfSessionDate('course-1', sessionDate);
  const registeredSameDay = new Date('2026-09-08T10:00:00+05:30');
  assert.ok(registeredSameDay.getTime() < createdAt.lt.getTime());
});

test('next-day registrant is excluded from prior session roster', () => {
  const sessionDate = istDateOnly('2026-09-08');
  const { createdAt } = courseRosterAsOfSessionDate('course-1', sessionDate);
  const registeredNextDay = new Date('2026-09-09T00:00:00+05:30');
  assert.ok(registeredNextDay.getTime() >= createdAt.lt.getTime());
});

test('day2 roster cutoff is after day1 students and same-day newcomers', () => {
  const day1End = courseRosterAsOfSessionDate('course-1', istDateOnly('2026-09-08')).createdAt.lt;
  const day2End = courseRosterAsOfSessionDate('course-1', istDateOnly('2026-09-09')).createdAt.lt;
  const day1Student = new Date('2026-09-08T12:00:00+05:30');
  const day2Newcomer = new Date('2026-09-09T09:00:00+05:30');
  assert.ok(day1Student.getTime() < day1End.getTime());
  assert.ok(day1Student.getTime() < day2End.getTime());
  assert.ok(day2Newcomer.getTime() >= day1End.getTime());
  assert.ok(day2Newcomer.getTime() < day2End.getTime());
});
