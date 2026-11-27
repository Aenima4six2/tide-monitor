import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOUR } from '../../shared/time.ts';
import { nearest, thresholdWindow } from './model.ts';
import { numeric } from '../providers/readings.ts';

test('an error-band crossing alone does not produce central onset or recovery times', () => {
  const points = [
    { t: HOUR, v: 0.5, low: 0.3, high: 0.7 },
    { t: 2 * HOUR, v: 0.8, low: 0.6, high: 1.1 },
    { t: 3 * HOUR, v: 0.7, low: 0.5, high: 0.9 },
  ];
  assert.deepEqual(thresholdWindow(points, 1, HOUR), {
    onset: null,
    end: null,
    peak: { t: 2 * HOUR, v: 0.8 },
    possibleStart: 2 * HOUR,
    possibleEnd: 3 * HOUR,
  });
});

test('missing source data is excluded from observation matches', () => {
  assert.equal(numeric(-999), null);
  assert.equal(numeric(''), null);
  assert.equal(numeric(-1.2), -1.2);
  assert.equal(nearest([{ t: HOUR, v: 0.8 }], 2 * HOUR, 9 * 60_000), null);
});
