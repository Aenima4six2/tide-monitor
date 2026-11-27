import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyLevelChange, comparePrediction } from '../calculations/dailyLevelChange.ts';

const zone = 'America/New_York';
const sample = (iso: string, v: number) => ({ t: Date.parse(iso), v });

test('compares actual readings and separates the predicted tide from the remainder', () => {
  const yesterday = sample('2026-11-26T16:18Z', 2.55);
  const today = sample('2026-11-27T16:18Z', 1.44);
  const pair = dailyLevelChange([yesterday, today], today.t, zone, 3)!;
  assert.equal(pair.today, today);
  assert.equal(pair.yesterday, yesterday);
  const predictions = [
    { ...yesterday, v: 0.8 },
    { ...today, v: 0.62 },
  ];
  const change = comparePrediction(pair, predictions)!;
  assert.equal(pair.change.toFixed(2), '-1.11');
  assert.equal(change.predicted.toFixed(2), '-0.18');
  assert.equal(change.remainder.toFixed(2), '-0.93');
  assert.equal(comparePrediction(pair, [predictions[0]]), null);
  assert.equal(comparePrediction(pair, [predictions[0], { t: today.t + 360_000, v: 5 }]), null);
});

test('compares the same station-local clock time across DST and year boundaries', () => {
  for (const [a, b] of [
    ['2026-03-07T16:18Z', '2026-03-08T15:18Z'],
    ['2026-10-31T15:18Z', '2026-11-01T16:18Z'],
    ['2026-12-31T16:18Z', '2027-01-01T16:18Z'],
  ]) {
    const yesterday = sample(a, 1);
    const today = sample(b, 2);
    assert.equal(dailyLevelChange([yesterday, today], today.t, zone, 3)?.change, 1);
  }
  const gap = sample('2026-03-09T06:30Z', 2); // 02:30 did not exist the previous day
  assert.equal(dailyLevelChange([sample('2026-03-08T07:30Z', 1), gap], gap.t, zone, 3), null);
  const repeated = sample('2026-11-02T06:30Z', 2);
  const first = sample('2026-11-01T05:30Z', 10);
  const second = sample('2026-11-01T06:30Z', 1);
  assert.equal(dailyLevelChange([first, second, repeated], repeated.t, zone, 3)?.change, 1);
});

test('handles irregular observations and excludes missing, future and wrong-day matches', () => {
  const today = sample('2026-11-27T16:18Z', 0);
  const yesterday = sample('2026-11-26T16:16Z', 1);
  assert.equal(
    dailyLevelChange([yesterday, today, { t: today.t + 1, v: 3 }], today.t, zone, 3)?.change,
    -1,
  );
  assert.equal(dailyLevelChange([yesterday, today], today.t, zone, 1), null);
  assert.equal(dailyLevelChange([yesterday], today.t, zone, 3), null);
  const midnight = sample('2026-11-27T05:01Z', 1);
  assert.equal(
    dailyLevelChange([sample('2026-11-26T04:59Z', 0), midnight], midnight.t, zone, 3),
    null,
  );
});

test('tries the other repeated hour and skips a closer reading on the wrong date', () => {
  const today = sample('2026-11-02T06:30Z', 2);
  const first = sample('2026-11-01T05:30Z', 1);
  assert.equal(dailyLevelChange([first, today], today.t, zone, 3)?.change, 1);
  const midnight = sample('2026-11-27T05:01Z', 2);
  const otherDay = sample('2026-11-26T04:59Z', 0);
  const yesterday = sample('2026-11-26T05:04Z', 1);
  assert.equal(dailyLevelChange([otherDay, yesterday, midnight], midnight.t, zone, 3)?.change, 1);
});
