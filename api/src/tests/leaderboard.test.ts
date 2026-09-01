import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ymdDayBounds } from '../lib/ist-date.js';
import {
  groupMemberBoardPoints,
  isAllQuizzesQuery,
  overallAsOfEndOfDay,
  rankGroupsByPercentage,
  scorePercentage,
} from '../lib/leaderboard-math.js';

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
  assert.notEqual(groupMemberBoardPoints(groupQuizPoints, activityPoints), allQuizPoints + activityPoints);
});

test('daily all-quizzes scope is the IST calendar day only', () => {
  const today = ymdDayBounds('2026-08-24');
  const yesterday = ymdDayBounds('2026-08-23');
  assert.ok(yesterday.end.getTime() <= today.start.getTime());
  assert.equal(yesterday.end.getTime(), today.start.getTime());
});
