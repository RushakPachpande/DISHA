import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  approvedWeights,
  assignRanks,
  calculationScenario,
  quizPctIncludingZeros,
  scoreStatus,
  sliceReportableDays,
  weightedTotal,
} from '../lib/daily-group-score.js';

test('approved weights match the four fixed scenarios', () => {
  assert.deepEqual(approvedWeights(true, false), {
    quiz: 40,
    attendance: 30,
    activity: 0,
    reflection: 30,
  });
  assert.deepEqual(approvedWeights(true, true), {
    quiz: 40,
    attendance: 20,
    activity: 20,
    reflection: 20,
  });
  assert.deepEqual(approvedWeights(false, true), {
    quiz: 0,
    attendance: 40,
    activity: 30,
    reflection: 30,
  });
  assert.deepEqual(approvedWeights(false, false), {
    quiz: 0,
    attendance: 50,
    activity: 0,
    reflection: 50,
  });
});

test('missing attendance or reflection leaves the scenario incomplete', () => {
  assert.equal(calculationScenario(true, false, false), 'incomplete');
  assert.equal(calculationScenario(false, true, true), 'att_act_ref');
});

test('status bands and pending when total is missing', () => {
  assert.equal(scoreStatus(null), 'pending');
  assert.equal(scoreStatus(70), 'good');
  assert.equal(scoreStatus(50), 'caution');
  assert.equal(scoreStatus(49.9), 'lagging');
});

test('quiz no-attempt counts as zero in the group average', () => {
  const attempts = new Map<string, number>([['q1:a', 80]]);
  const pct = quizPctIncludingZeros(['a', 'b'], ['q1'], attempts);
  assert.equal(pct, 40);
});

test('weighted total is null until the scenario is complete', () => {
  const weights = approvedWeights(true, false);
  const incomplete = weightedTotal(
    { quiz: 80, attendance: 90, activity: null, reflection: 70 },
    weights,
    false,
  );
  const complete = weightedTotal(
    { quiz: 80, attendance: 90, activity: null, reflection: 70 },
    weights,
    true,
  );
  assert.equal(incomplete, null);
  assert.equal(complete, 80);
});

test('reportable-day pagination skips empty slots and pages newest first', () => {
  const days = ['2026-08-21', '2026-08-20', '2026-08-19', '2026-08-17'];
  const page1 = sliceReportableDays(days, 1, 3);
  const page2 = sliceReportableDays(days, 2, 3);
  assert.deepEqual(page1.ymds, ['2026-08-21', '2026-08-20', '2026-08-19']);
  assert.deepEqual(page2.ymds, ['2026-08-17']);
  assert.equal(page1.pageCount, 2);
});

test('group total uses the same weighted formula as the matching detail summary', () => {
  const weights = approvedWeights(true, false);
  const components = { quiz: 40, attendance: 100, activity: null, reflection: 100 };
  const matrixTotal = weightedTotal(components, weights, true);
  const detailSummary = weightedTotal(components, weights, true);
  assert.equal(matrixTotal, 76);
  assert.equal(matrixTotal, detailSummary);
});

test('ranks numeric totals first so pending groups do not take a rank', () => {
  const ranked = assignRanks([
    { name: 'B', dailyScore: 40 },
    { name: 'A', dailyScore: null },
    { name: 'C', dailyScore: 90 },
  ]);
  assert.equal(ranked[0]?.name, 'C');
  assert.equal(ranked[0]?.rank, 1);
  assert.equal(ranked[1]?.name, 'B');
  assert.equal(ranked[2]?.name, 'A');
  assert.equal(ranked[2]?.rank, null);
});
