import assert from 'node:assert/strict';
import test from 'node:test';
import { DAY } from '../../shared/time.ts';
import type { ArchiveReading } from '../../shared/snapshots.ts';
import { chartSamples, isolatedRadius } from '../calculations/chartSamples.ts';

test('daily traces skip missing dates and isolated observations have visible points', () => {
  const points: ArchiveReading[] = [
    { t: 0, v: 1 },
    { t: 2 * DAY, v: 0 },
    { t: 3 * DAY, v: 2 },
    { t: 4 * DAY, v: 3, breakBefore: true },
  ];
  const data = chartSamples(points, 0, 4 * DAY, DAY);
  assert.deepEqual(data, [
    { x: 0, y: 1 },
    { x: DAY, y: null },
    { x: 2 * DAY, y: 0 },
    { x: 3 * DAY, y: 2 },
    { x: 3.5 * DAY, y: null },
    { x: 4 * DAY, y: 3 },
  ]);
  assert.deepEqual(
    data.map((_, i) => isolatedRadius(data, i)),
    [3, 0, 0, 0, 0, 3],
  );
  const singleton = chartSamples(points, 2 * DAY, 2 * DAY, DAY);
  assert.equal(isolatedRadius(singleton, 0), 3);
});
