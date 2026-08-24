import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayAttendanceMark, overallAttendanceRange, studentOverallDayStats } from './attendance-report-math.js';

test('overall range uses induction start through today', () => {
  const range = overallAttendanceRange(
    { start: '2026-08-18', end: '2026-08-30' },
    '2026-08-18',
    '2026-08-24',
  );
  assert.deepEqual(range, { from: '2026-08-18', to: '2026-08-24' });
});

test('overall range caps at induction end after the program', () => {
  const range = overallAttendanceRange(
    { start: '2026-08-18', end: '2026-08-22' },
    '2026-08-18',
    '2026-08-24',
  );
  assert.deepEqual(range, { from: '2026-08-18', to: '2026-08-22' });
});

test('overall range falls back to the first session when start is unset', () => {
  const range = overallAttendanceRange({ start: null, end: null }, '2026-08-19', '2026-08-24');
  assert.deepEqual(range, { from: '2026-08-19', to: '2026-08-24' });
});

test('days present and absent count unique session days, not sessions', () => {
  const sessionYmds = ['2026-08-18', '2026-08-19', '2026-08-20', '2026-08-21'];
  const present = new Set(['2026-08-18', '2026-08-20']);
  const stats = studentOverallDayStats(sessionYmds, present, '2026-08-18');
  assert.equal(stats.daysPresent, 2);
  assert.equal(stats.daysAbsent, 2);
  assert.equal(stats.attendancePct, 50);
});

test('late registration does not count earlier session days as absent', () => {
  const sessionYmds = ['2026-08-18', '2026-08-19', '2026-08-20', '2026-08-21'];
  const present = new Set(['2026-08-20']);
  const stats = studentOverallDayStats(sessionYmds, present, '2026-08-20');
  assert.equal(stats.daysPresent, 1);
  assert.equal(stats.daysAbsent, 1);
  assert.equal(stats.attendancePct, 25);
});

test('first registration day present is not 100 percent of the program', () => {
  const sessionYmds = ['2026-08-19', '2026-08-20', '2026-08-21', '2026-08-22', '2026-08-24'];
  const stats = studentOverallDayStats(sessionYmds, new Set(['2026-08-24']), '2026-08-24');
  assert.equal(stats.daysPresent, 1);
  assert.equal(stats.daysAbsent, 0);
  assert.equal(stats.attendancePct, 20);
});

test('no program session days leaves overall percent empty', () => {
  const stats = studentOverallDayStats([], new Set(), '2026-08-21');
  assert.equal(stats.daysPresent, 0);
  assert.equal(stats.daysAbsent, 0);
  assert.equal(stats.attendancePct, null);
});

test('late registration uses NR instead of absent on earlier session days', () => {
  assert.equal(dayAttendanceMark('2026-08-20', '2026-08-22', true, false), 'NR');
  assert.equal(dayAttendanceMark('2026-08-22', '2026-08-22', true, false), 'A');
  assert.equal(dayAttendanceMark('2026-08-22', '2026-08-22', true, true), 'P');
  assert.equal(dayAttendanceMark('2026-08-20', '2026-08-22', false, false), null);
});
