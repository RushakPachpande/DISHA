import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeEnneagramResult } from '../../lib/assessment-engines/enneagram.js';

function answersForCounts(counts: number[]) {
  const answers: { dimensionKey: string; answeredYes: boolean | null }[] = [];
  counts.forEach((count, index) => {
    const key = String(index + 1);
    for (let i = 0; i < 9; i += 1) {
      answers.push({ dimensionKey: key, answeredYes: i < count });
    }
  });
  return answers;
}

test('counts Yes answers per type and ignores No/blank', () => {
  const result = computeEnneagramResult([
    { dimensionKey: '1', answeredYes: true },
    { dimensionKey: '1', answeredYes: true },
    { dimensionKey: '1', answeredYes: false },
    { dimensionKey: '1', answeredYes: null },
    { dimensionKey: '2', answeredYes: true },
  ]);
  assert.equal(result.readings[0]?.yesCount, 2);
  assert.equal(result.readings[1]?.yesCount, 1);
  assert.equal(result.totalYes, 3);
});

test('fills prominent bands by exact count and Nil when missing', () => {
  const result = computeEnneagramResult(answersForCounts([8, 7, 5, 2, 2, 2, 2, 2, 2]));
  const p0 = result.prominent.find((row) => row.code === 'P0');
  const p1 = result.prominent.find((row) => row.code === 'P1');
  const p2 = result.prominent.find((row) => row.code === 'P2');
  const p3 = result.prominent.find((row) => row.code === 'P3');
  assert.equal(p0?.value, 8);
  assert.deepEqual(
    p0?.types?.map((row) => row.number),
    [1],
  );
  assert.equal(p1?.value, 7);
  assert.deepEqual(
    p1?.types?.map((row) => row.number),
    [2],
  );
  assert.equal(p2?.types, null);
  assert.equal(p3?.value, 5);
  assert.deepEqual(
    p3?.types?.map((row) => row.number),
    [3],
  );
});

test('assigns overlap to prominent and leaves remainder as dominant/neutral', () => {
  const result = computeEnneagramResult(answersForCounts([9, 9, 9, 5, 4, 1, 1, 1, 1]));
  const prominentNumbers = result.prominent.flatMap((row) => row.types?.map((t) => t.number) ?? []);
  const dominantNumbers = result.dominant.flatMap((row) => row.types?.map((t) => t.number) ?? []);
  assert.deepEqual(prominentNumbers.sort(), [1, 2, 3]);
  assert.ok(!dominantNumbers.includes(1));
  assert.ok(dominantNumbers.includes(5));
  assert.deepEqual(
    result.neutral.map((row) => row.number),
    [4],
  );
});
