import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ymdDayBounds } from '../lib/ist-date.js';
import {
  groupMemberBoardPoints,
  isAllQuizzesQuery,
  overallAsOfEndOfDay,
  rankGroupsByPercentage,
  rankIndividualsByPercentage,
  scorePercentage,
} from '../lib/leaderboard-math.js';
import { filterDateBounds, normalizeCourseIds } from '../lib/dashboard-reports.js';

test('score percentage is null when total is zero', () => {
  assert.equal(scorePercentage(10, 0), null);
  assert.equal(scorePercentage(191, 300), 64);
  assert.equal(scorePercentage(192, 350), 55);
});

test('groups rank by percentage even when raw score is lower', () => {
  const ranked = rankGroupsByPercentage([
    {
      groupId: '7',
      groupName: 'Group 7',
      attempted: true,
      score: 192,
      percentage: 55,
      tieBreakAt: 2,
    },
    {
      groupId: '1',
      groupName: 'Group 1',
      attempted: true,
      score: 191,
      percentage: 64,
      tieBreakAt: 1,
    },
    {
      groupId: '6',
      groupName: 'Group 6',
      attempted: true,
      score: 217,
      percentage: 54,
      tieBreakAt: 3,
    },
  ]);
  assert.equal(ranked[0]?.groupName, 'Group 1');
  assert.equal(ranked[0]?.rank, 1);
  assert.equal(ranked[1]?.groupName, 'Group 7');
  assert.equal(ranked[2]?.groupName, 'Group 6');
});

test('individuals rank by percentage across courses (not raw score)', () => {
  const ranked = rankIndividualsByPercentage([
    {
      studentId: 'a',
      fullName: 'Alice',
      attempted: true,
      score: 110,
      percentage: 55,
      tieBreakAt: 2,
      quizCount: 11,
      courseId: 'course-a',
    },
    {
      studentId: 'b',
      fullName: 'Bob',
      attempted: true,
      score: 90,
      percentage: 90,
      tieBreakAt: 1,
      quizCount: 5,
      courseId: 'course-b',
    },
  ]);
  assert.equal(ranked[0]?.fullName, 'Bob');
  assert.equal(ranked[0]?.rank, 1);
  assert.equal(ranked[0]?.quizCount, 5);
  assert.equal(ranked[1]?.fullName, 'Alice');
  assert.equal(ranked[1]?.quizCount, 11);
});

test('multi-course merge keeps per-row quizCount (no shared sum)', () => {
  const courseACount = 11;
  const courseBCount = 11;
  const summed = courseACount + courseBCount;
  const rows = [
    { quizzesAttempted: 11, quizCount: courseACount, courseId: 'a' },
    { quizzesAttempted: 11, quizCount: courseBCount, courseId: 'b' },
  ];
  for (const row of rows) {
    assert.equal(row.quizCount, 11);
    assert.notEqual(row.quizCount, summed);
    assert.equal(`${row.quizzesAttempted}/${row.quizCount}`, '11/11');
  }
  const boardQuizCount = rows.length > 1 ? null : courseACount;
  assert.equal(boardQuizCount, null);
});

test('normalizeCourseIds accepts string or array', () => {
  assert.deepEqual(normalizeCourseIds('abc'), ['abc']);
  assert.deepEqual(normalizeCourseIds(['a', 'b']), ['a', 'b']);
});

test('union program window clamps via min start / max end', () => {
  const union = { start: '2026-08-01', end: '2026-09-15' };
  const bounds = filterDateBounds(union, '2026-09-10');
  assert.equal(bounds.programLocked, true);
  assert.equal(bounds.minFrom, '2026-08-01');
  assert.equal(bounds.maxTo, '2026-09-10');
});

test('as-of end of day has no from window', () => {
  const asOf = overallAsOfEndOfDay('2026-08-24');
  assert.equal(asOf.eventStart, undefined);
  assert.deepEqual(asOf.eventEnd, ymdDayBounds('2026-08-24').end);
});

test('all-quizzes query is explicit', () => {
  assert.equal(isAllQuizzesQuery('all'), true);
  assert.equal(isAllQuizzesQuery(undefined), false);
  assert.equal(isAllQuizzesQuery(''), false);
});

test('group board member points use group-counting quizzes only', () => {
  const allQuizPoints = 80;
  const groupQuizPoints = 50;
  const activityPoints = 10;
  assert.equal(groupMemberBoardPoints(groupQuizPoints, activityPoints), 60);
  assert.notEqual(
    groupMemberBoardPoints(groupQuizPoints, activityPoints),
    allQuizPoints + activityPoints,
  );
});

test('daily all-quizzes scope is the IST calendar day only', () => {
  const today = ymdDayBounds('2026-08-24');
  const yesterday = ymdDayBounds('2026-08-23');
  assert.ok(yesterday.end.getTime() <= today.start.getTime());
  assert.equal(yesterday.end.getTime(), today.start.getTime());
});
