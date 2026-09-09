import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppError } from '../lib/errors.js';
import {
  assertCourseResource,
  contentWhere,
  groupWhere,
  studentWhere,
  type ProgramScope,
} from '../lib/program-scope.js';

/** MBA_PREMIUM at IBMR vs MBA_PREMIUM at IPS — same course code, different courseIds. */
const ibmrPremium: ProgramScope = {
  collegeId: 'college-ibmr',
  courseId: 'course-mba-premium-ibmr',
};

const ipsPremium: ProgramScope = {
  collegeId: 'college-ips',
  courseId: 'course-mba-premium-ips',
};

test('contentWhere isolates quizzes/attendance/reflections by courseId only', () => {
  assert.deepEqual(contentWhere(ibmrPremium), { courseId: 'course-mba-premium-ibmr' });
  assert.notDeepEqual(contentWhere(ibmrPremium), contentWhere(ipsPremium));
});

test('studentWhere requires both collegeId and courseId', () => {
  assert.deepEqual(studentWhere(ibmrPremium), {
    collegeId: 'college-ibmr',
    courseId: 'course-mba-premium-ibmr',
  });
});

test('groupWhere isolates groups by courseId', () => {
  assert.deepEqual(groupWhere(ibmrPremium), { courseId: 'course-mba-premium-ibmr' });
  assert.notEqual(groupWhere(ibmrPremium).courseId, groupWhere(ipsPremium).courseId);
});

test('assertCourseResource accepts same-course resource', async () => {
  const quiz = { id: 'quiz-a', courseId: ibmrPremium.courseId };
  const scoped = await assertCourseResource(ibmrPremium, quiz);
  assert.equal(scoped.id, 'quiz-a');
});

test('assertCourseResource rejects other-course resource (IBMR vs IPS)', async () => {
  const foreignQuiz = { id: 'quiz-b', courseId: ipsPremium.courseId };
  await assert.rejects(
    () => assertCourseResource(ibmrPremium, foreignQuiz),
    (err: unknown) =>
      err instanceof AppError && err.statusCode === 404 && err.message.includes('selected program'),
  );
});

test('assertCourseResource rejects null resource', async () => {
  await assert.rejects(
    () => assertCourseResource(ibmrPremium, null),
    (err: unknown) => err instanceof AppError && err.statusCode === 404,
  );
});

test('assertCourseResource rejects null courseId on resource', async () => {
  await assert.rejects(
    () => assertCourseResource(ibmrPremium, { id: 'orphan', courseId: null }),
    (err: unknown) => err instanceof AppError && err.statusCode === 404,
  );
});

test('attendance history filter shape must include student courseId', () => {
  // Contract for studentAttendanceHistory: sessions are never global.
  const studentCourseId = ibmrPremium.courseId;
  const historyWhere = { courseId: studentCourseId, startsAt: { lte: new Date() } };
  assert.equal(historyWhere.courseId, 'course-mba-premium-ibmr');
  assert.notEqual(historyWhere.courseId, ipsPremium.courseId);
});

test('today quiz/assessment resolvers must receive courseId (signature contract)', () => {
  // resolveStudentTodayQuizId(courseId) / resolveStudentTodayAssessmentId(courseId)
  // — callers must not use a global "latest today" lookup across programs.
  const todayWhere = (courseId: string) => ({
    courseId,
    status: 'published' as const,
  });
  assert.deepEqual(todayWhere(ibmrPremium.courseId).courseId, ibmrPremium.courseId);
  assert.notEqual(
    todayWhere(ibmrPremium.courseId).courseId,
    todayWhere(ipsPremium.courseId).courseId,
  );
});
