import { HOUR } from '../../shared/time.ts';
import { formTime } from '../formatting/time.ts';
import type { BandPoint, Point, Tide } from '../../shared/water.ts';
import type {
  Dashboard,
  StationDashboard,
  SceneDay,
  TideCoverage,
} from '../../shared/snapshots.ts';
import type { Site } from '../../shared/stations.ts';

type Reading = {
  label: string;
  kind: 'observed' | 'delayed' | 'forecast' | 'tide' | 'unavailable';
  point: Point | null;
  band?: { low: number; high: number };
};

function previous(points: Point[], t: number, maxAge: number) {
  const point = points.findLast(row => row.t <= t);
  return point && t - point.t <= maxAge ? point : null;
}

// Interpolate only between adjacent guidance samples, within the product's supported cadence.
function interpolate(points: (Point | BandPoint)[], t: number, gap: number) {
  const i = points.findIndex(row => row.t >= t);
  if (i < 0) return null;
  const after = points[i],
    before = after.t === t ? after : points[i - 1];
  if (!before || after.t - before.t > gap) return null;
  const k = after.t === before.t ? 0 : (t - before.t) / (after.t - before.t);
  const mix = (a: number, b: number) => a + (b - a) * k;
  const bandPoint = (p: Point): p is BandPoint => 'low' in p && 'high' in p;
  return {
    point: { t, v: mix(before.v, after.v) },
    band:
      bandPoint(before) && bandPoint(after)
        ? { low: mix(before.low, after.low), high: mix(before.high, after.high) }
        : undefined,
  };
}

type LocalWater = Pick<Dashboard, 'feeds' | 'levels' | 'localTide' | 'forecast'>;
type StationWater = Pick<StationDashboard, 'feeds' | 'observed' | 'modeled' | 'astronomical'>;
export function sceneWater(
  site: Pick<Site, 'product'>,
  local: LocalWater | null,
  gauge: StationWater | null,
  archive: SceneDay | null,
  t: number,
  now: number,
  live: boolean,
): Reading {
  const creek = site.product === 'local';
  const observed = (creek ? local?.levels.mouth : gauge?.observed) ?? [];
  if (live) {
    const point = previous(observed, now, Infinity);
    const feed = creek ? local?.feeds.mouth : gauge?.feeds.observed;
    const delayed =
      feed?.state !== 'current' ||
      (point && now - point.t > (site.product === 'usgs' ? 2 : 1) * HOUR);
    return {
      kind: !point ? 'unavailable' : delayed ? 'delayed' : 'observed',
      label: !point
        ? 'Live observation unavailable'
        : delayed
          ? 'Latest observation · delayed'
          : 'Live observation',
      point,
    };
  }
  if (t <= now) {
    const gap = site.product === 'usgs' ? HOUR : 18 * 60_000;
    const candidates = [previous(observed, t, gap), previous(archive?.observed ?? [], t, gap)];
    const point = candidates.reduce<Point | null>(
      (best, p) => (p && (!best || p.t > best.t) ? p : best),
      null,
    );
    return {
      kind: point ? 'observed' : 'unavailable',
      label: point ? 'Historical observation' : 'No observation near this time',
      point,
    };
  }
  if (creek) {
    const forecast =
      local?.feeds.mouth.state === 'current' && interpolate(local.forecast, t, HOUR / 4);
    if (forecast) return { kind: 'forecast', label: 'Creek gauge forecast', ...forecast };
    const usual = interpolate(local?.localTide ?? [], t, HOUR / 4);
    if (usual)
      return { kind: 'tide', label: 'Usual tide estimate · forecast unavailable', ...usual };
  } else if (site.product === 'noaa') {
    const modeled = gauge?.feeds.modeled.state === 'current' && interpolate(gauge.modeled, t, HOUR);
    if (modeled) return { kind: 'forecast', label: 'NOAA water-level forecast', ...modeled };
    const tide =
      interpolate(gauge?.astronomical ?? [], t, 6 * 60_000) ??
      interpolate(archive?.astronomical ?? [], t, 6 * 60_000);
    if (tide) return { kind: 'tide', label: 'NOAA astronomical prediction', ...tide };
  }
  return { kind: 'unavailable', label: 'No water-level forecast for this time', point: null };
}

// Alternating highs and lows normally bracket a half-cycle. Never bridge a missing turn.
function adjacentTurns(a: Tide, b: Tide) {
  return a.type !== b.type && b.t > a.t && b.t - a.t <= 18 * HOUR;
}

export function stationPrediction(t: number, events: Tide[], samples: Point[]) {
  const i = events.findIndex(row => row.t >= t);
  const b = events[i],
    a = events[i - 1];
  if (b?.t === t) return { feet: b.v, label: b.type === 'H' ? 'Predicted high' : 'Predicted low' };
  const harmonic = interpolate(samples, t, 6 * 60_000);
  const phase = a && b && adjacentTurns(a, b) ? (b.type === 'H' ? 'Rising' : 'Falling') : null;
  if (harmonic)
    return {
      feet: harmonic.point.v,
      label: phase ? phase + ' · NOAA prediction' : 'NOAA prediction',
    };
  if (!a || !b || !adjacentTurns(a, b)) return null;
  const fraction = (1 - Math.cos((Math.PI * (t - a.t)) / (b.t - a.t))) / 2;
  return { feet: a.v + fraction * (b.v - a.v), label: phase + ' · estimated between NOAA tides' };
}

export function stationDayHigh(date: string, zone: string, events: Tide[]) {
  const localDay = (row: Tide) => formTime(row.t, zone).slice(0, 10);
  const before = events.findLastIndex(row => localDay(row) < date);
  const after = events.findIndex(row => localDay(row) > date);
  if (before < 0 || after <= before + 1) return null;
  let high: Tide | null = null;
  for (let i = before + 1; i <= after; i++) {
    const row = events[i];
    if (!adjacentTurns(events[i - 1], row)) return null;
    if (i < after && row.type === 'H' && (!high || row.v > high.v)) high = row;
  }
  return high;
}

// Within the current prediction series, a revised turn supersedes its old time as well as height.
export function sceneTideEvents(current: Tide[], archive: Tide[], coverage?: TideCoverage) {
  if (!current.length) return archive;
  const start = coverage?.start ?? current[0].t,
    end = coverage?.end ?? current[current.length - 1].t + 1;
  return [
    ...archive.filter(row => row.t < start),
    ...current,
    ...archive.filter(row => row.t >= end),
  ];
}

export function nextSceneTide(t: number, chronologicalEvents: Tide[]) {
  return chronologicalEvents.find(row => row.t > t && row.t - t <= 30 * HOUR);
}
