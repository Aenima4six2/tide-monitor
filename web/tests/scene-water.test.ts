import assert from 'node:assert/strict';
import test from 'node:test';
import {
  nextSceneTide,
  sceneTideEvents,
  sceneWater,
  stationDayHigh,
  stationPrediction,
} from '../calculations/sceneWater.ts';
import { HOUR } from '../../shared/time.ts';
import type { Feed, Tide } from '../../shared/water.ts';
import type { StationDashboard } from '../../shared/snapshots.ts';

const now = Date.UTC(2026, 10, 24);
test('station predictions respect published extrema, harmonic samples and missing turns', () => {
  const a: Tide = { t: now, type: 'L', v: -0.4 },
    b: Tide = { t: now + 6 * HOUR, type: 'H', v: 1.2 };
  const t = now + 3 * HOUR;
  assert.equal(stationPrediction(now, [a, b], [])?.feet, -0.4);
  assert.equal(stationPrediction(b.t, [a, b], [])?.feet, 1.2);
  assert.ok(Math.abs(stationPrediction(t, [a, b], [])!.feet - 0.4) < 1e-10);
  assert.equal(stationPrediction(t, [a, b], [{ t, v: 0.65 }])?.feet, 0.65);
  assert.equal(stationPrediction(t, [a, { ...b, type: 'L' }], []), null);
  assert.equal(stationPrediction(t, [a, { ...b, t: now + 24 * HOUR }], []), null);
  assert.equal(stationPrediction(now - 1, [a, b], []), null);
});
test('daily high uses the complete station-local date including the extra fall DST hour', () => {
  const events: Tide[] = [
    ['2025-11-02T03:30Z', 'H', 3],
    ['2025-11-02T10:00Z', 'L', 0],
    ['2025-11-02T16:00Z', 'H', 1],
    ['2025-11-02T22:15Z', 'L', 0.1],
    ['2025-11-03T04:45Z', 'H', 2],
    ['2025-11-03T11:00Z', 'L', 0.2],
  ].map(([iso, type, v]) => ({
    t: Date.parse(String(iso)),
    type: type as Tide['type'],
    v: Number(v),
  }));
  assert.equal(stationDayHigh('2025-11-02', 'America/New_York', events)?.v, 2);
  assert.equal(stationDayHigh('2025-11-02', 'America/New_York', events.slice(1)), null);
});
test('next tide uses the first future event relative to the selected time', () => {
  const soon: Tide = { t: now + HOUR, type: 'L', v: 0.2 };
  const later: Tide = { t: now + 7 * HOUR, type: 'H', v: 2 };
  assert.equal(nextSceneTide(now, [soon, later]), soon);
  assert.equal(nextSceneTide(soon.t, [soon, later]), later);
  const old = { ...later, t: later.t - 60000 };
  const previous = { ...later, t: now - HOUR };
  assert.deepEqual(sceneTideEvents([soon, later], [previous, old]), [previous, soon, later]);
});
test('query dates supersede revised extrema beyond the current event endpoints', () => {
  const current: Tide[] = [
    { t: now + 5 * 60_000, type: 'L', v: 0.2 },
    { t: now + 24 * HOUR - 5 * 60_000, type: 'H', v: 2 },
  ];
  const previous = { ...current[0], t: now - 60_000 };
  const next = { ...current[1], t: now + 24 * HOUR };
  const archived = [
    previous,
    { ...current[0], t: now },
    { ...current[1], t: now + 24 * HOUR - 60_000 },
    next,
  ];
  assert.deepEqual(sceneTideEvents(current, archived, { start: now, end: next.t }), [
    previous,
    ...current,
    next,
  ]);
});
const feed: Feed = { state: 'current', latest: now, fetchedAt: now };
const gauge: Pick<StationDashboard, 'observed' | 'feeds' | 'modeled' | 'astronomical'> = {
  observed: [
    { t: now - HOUR, v: 2 },
    { t: now, v: 3 },
  ],
  feeds: { observed: feed, modeled: feed },
  modeled: [
    { t: now, v: 3 },
    { t: now + HOUR, v: 4 },
  ],
  astronomical: [
    { t: now + 2 * HOUR, v: 2 },
    { t: now + 2.1 * HOUR, v: 3 },
  ],
};
test('station card uses measured samples only at or before a historical instant and preserves missing intervals', () => {
  const water = (t: number) => sceneWater({ product: 'noaa' }, null, gauge, null, t, now, false);
  assert.deepEqual(water(now - HOUR + 1000).point, gauge.observed[0]);
  assert.equal(water(now - 60_000).point, null);
  assert.equal(sceneWater({ product: 'noaa' }, null, gauge, null, now, now, true).point?.v, 3);
});
test('NOAA future guidance respects product horizons, data gaps, and feed freshness', () => {
  const water = (t: number) => sceneWater({ product: 'noaa' }, null, gauge, null, t, now, false);
  assert.deepEqual(water(now + HOUR / 2).point, { t: now + HOUR / 2, v: 3.5 });
  assert.equal(water(now + 2.05 * HOUR).label, 'NOAA astronomical prediction');
  assert.equal(water(now + 2.05 * HOUR).point?.v, 2.5);
  assert.equal(water(now + 4 * HOUR).point, null);
  const stale = { ...gauge, feeds: { modeled: { ...feed, state: 'stale' as const } } };
  assert.equal(
    sceneWater({ product: 'noaa' }, null, stale, null, now + HOUR, now, false).point,
    null,
  );
  assert.equal(
    sceneWater({ product: 'usgs' }, null, gauge, null, now + HOUR, now, false).point,
    null,
  );
  assert.equal(nextSceneTide(now, [{ t: now + 100 * HOUR, v: 1, type: 'H' }]), undefined);
});
