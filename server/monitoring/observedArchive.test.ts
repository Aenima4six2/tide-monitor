import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleReadings } from './observedArchive.ts';

test('annual sampling keeps the actual log reading, extrema and ends, and never joins outages', () => {
  const rows = [3, 1, 4, 6, 8, 5, 2, 3].map((v, t) => ({ t, v }));
  rows.push({ t: 15, v: 7 }, { t: 30, v: 9 });
  const samples = sampleReadings(rows, 2, new Set([3]));
  assert.deepEqual(samples, [
    rows[0],
    rows[1],
    rows[3],
    rows[4],
    rows[7],
    { ...rows[8], breakBefore: true },
    { ...rows[9], breakBefore: true },
  ]);
});
