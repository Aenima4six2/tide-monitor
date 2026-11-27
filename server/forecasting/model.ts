import { nearest } from '../../shared/water.ts';
import { DAY, HOUR, localDate } from '../../shared/time.ts';
import type { Accuracy, BandPoint, Point, Window } from '../../shared/water.ts';

export { nearest };

// Both series must describe the same gauge in the same vertical datum.
export function forecastDeparture(forecast: Point[], baseline: Point[], now: number) {
  let best: { point: Point; expected: number; excess: number } | null = null;
  let i = 0;
  for (const point of forecast) {
    if (point.t <= now || point.t > now + DAY) continue;
    while (i < baseline.length && baseline[i].t < point.t) i++;
    const right = baseline[i];
    if (!right) break;
    let expected = right.v;
    if (right.t !== point.t) {
      const left = baseline[i - 1];
      if (!left || right.t - left.t > 15 * 60_000) continue;
      expected = left.v + ((right.v - left.v) * (point.t - left.t)) / (right.t - left.t);
    }
    const excess = point.v - expected;
    if (!best || excess > best.excess) best = { point, expected, excess };
  }
  return best;
}

export function quantile(values: number[], fraction: number) {
  const ordered = [...values].sort((a, b) => a - b);
  const index = (ordered.length - 1) * fraction;
  const lower = Math.floor(index);
  return ordered[lower] + (ordered[Math.ceil(index)] - ordered[lower]) * (index - lower);
}

export function fitLinear(rows: { x: number[]; y: number }[], ridge = 0.001) {
  if (!rows.length) return null;
  const length = rows[0].x.length;
  const matrix = Array.from({ length }, (_, i) =>
    Array.from({ length: length + 1 }, (_, j) => (i === j && i > 0 ? ridge : 0)),
  );
  for (const { x, y } of rows) {
    for (let i = 0; i < length; i++) {
      for (let j = 0; j < length; j++) matrix[i][j] += x[i] * x[j];
      matrix[i][length] += x[i] * y;
    }
  }
  for (let i = 0; i < length; i++) {
    let pivot = i;
    for (let row = i + 1; row < length; row++)
      if (Math.abs(matrix[row][i]) > Math.abs(matrix[pivot][i])) pivot = row;
    [matrix[i], matrix[pivot]] = [matrix[pivot], matrix[i]];
    const divisor = matrix[i][i];
    if (Math.abs(divisor) < 1e-9) return null;
    for (let column = i; column <= length; column++) matrix[i][column] /= divisor;
    for (let row = 0; row < length; row++) {
      if (row === i) continue;
      const factor = matrix[row][i];
      for (let column = i; column <= length; column++)
        matrix[row][column] -= factor * matrix[i][column];
    }
  }
  return (x: number[]) => x.reduce((sum, value, i) => sum + value * matrix[i][length], 0);
}

const periods = [12.4206012, 12, 12.6583475, 23.934472, 25.819342, 6.2103006];
export function fitTide(points: Point[]) {
  const origin = Date.UTC(2025, 0, 1);
  const span = (points.at(-1)?.t ?? 0) - (points[0]?.t ?? 0);
  const cycleHours = span >= 365 * DAY ? [...periods, 365.2425 * 24] : periods;
  const terms = (t: number) => [
    1,
    ...cycleHours.flatMap(period => {
      const phase = (2 * Math.PI * (((t - origin) / HOUR) % period)) / period;
      return [Math.cos(phase), Math.sin(phase)];
    }),
  ];
  const fit = fitLinear(points.filter((_, i) => i % 5 === 0).map(p => ({ x: terms(p.t), y: p.v })));
  return fit && ((t: number) => fit(terms(t)));
}

const leads = [3, 6, 12, 24];
export const estimate = (baseline: (t: number) => number, initial: Point, t: number) =>
  baseline(t) + (initial.v - baseline(initial.t)) * Math.exp(-(t - initial.t) / (36 * HOUR));

export function validate(points: Point[]) {
  const first = points[0]?.t;
  const last = points.at(-1)?.t;
  if (first === undefined || last === undefined || last - first < 280 * DAY) return null;
  const calibrationStart = last - 145 * DAY;
  const evaluationStart = last - 75 * DAY;
  const baseline = fitTide(points.filter(p => p.t < calibrationStart));
  if (!baseline) return null;
  const skill: Accuracy[] = [];
  for (const lead of leads) {
    const errors: number[] = [];
    const test: { error: number; persistence: number; tide: number }[] = [];
    for (let t = calibrationStart; t + lead * HOUR <= last; t += 12 * HOUR) {
      const from = nearest(points, t, 9 * 60_000);
      const to = nearest(points, t + lead * HOUR, 9 * 60_000);
      if (!from || !to) continue;
      const error = to.v - estimate(baseline, from, to.t);
      if (to.t < evaluationStart) errors.push(error);
      else if (from.t >= evaluationStart)
        test.push({ error, persistence: to.v - from.v, tide: to.v - baseline(to.t) });
    }
    if (errors.length < 72 || test.length < 72) break;
    const mae = (key: 'error' | 'persistence' | 'tide') =>
      test.reduce((sum, row) => sum + Math.abs(row[key]), 0) / test.length;
    const lowError = Math.min(0, quantile(errors, 0.05));
    const highError = Math.max(0, quantile(errors, 0.95));
    skill.push({
      lead,
      count: test.length,
      mae: mae('error'),
      persistenceMae: mae('persistence'),
      tideMae: mae('tide'),
      lowError,
      highError,
      coverage:
        test.filter(row => row.error >= lowError && row.error <= highError).length / test.length,
    });
  }
  const verified: Accuracy[] = [];
  for (const row of skill) {
    if (row.mae >= Math.min(row.persistenceMae, row.tideMae)) break;
    verified.push(row);
  }
  return { baseline, skill, verified };
}

export function forecast(
  model: NonNullable<ReturnType<typeof validate>>,
  initial: Point,
  now: number,
): BandPoint[] {
  const last = model.verified.at(-1);
  if (!last || now - initial.t > HOUR || initial.t > now) return [];
  const result: BandPoint[] = [];
  for (let t = initial.t; t <= initial.t + last.lead * HOUR; t += 15 * 60_000) {
    const lead = (t - initial.t) / HOUR;
    const upperIndex = model.verified.findIndex(row => row.lead >= lead);
    const upper = model.verified[upperIndex];
    const lower = model.verified[upperIndex - 1] ?? { lead: 0, lowError: 0, highError: 0 };
    const progress = (lead - lower.lead) / (upper.lead - lower.lead);
    const lowError = lower.lowError + (upper.lowError - lower.lowError) * progress;
    const highError = lower.highError + (upper.highError - lower.highError) * progress;
    const v = estimate(model.baseline, initial, t);
    result.push({ t, v, low: v + Math.min(0, lowError), high: v + Math.max(0, highError) });
  }
  return result;
}

export function thresholdWindow(
  points: BandPoint[],
  threshold: number | null,
  now: number,
): Window | null {
  if (threshold === null) return null;
  const future = points.filter(point => point.t >= now);
  const first = future.findIndex(point => point.high >= threshold);
  if (first < 0) return null;
  let end = first + 1;
  while (end < future.length && future[end].high >= threshold) end++;
  const event = future.slice(first, end);
  const peak = event.reduce((highest, point) => (point.v > highest.v ? point : highest));
  const centralStart = event.findIndex(point => point.v >= threshold);
  const centralEnd =
    centralStart < 0
      ? null
      : (future.slice(first + centralStart + 1).find(point => point.v < threshold)?.t ?? null);
  return {
    onset: centralStart < 0 || first + centralStart === 0 ? null : event[centralStart].t,
    peak: { t: peak.t, v: peak.v },
    end: centralEnd,
    possibleStart: first === 0 ? null : event[0].t,
    possibleEnd: future[end]?.t ?? null,
  };
}

export function dailyPeaks(points: Point[], zone?: string) {
  const groups = new Map<string, { peak: number; sum: number; count: number }>();
  for (const point of points) {
    const key = localDate(point.t, zone);
    const item = groups.get(key) ?? { peak: -Infinity, sum: 0, count: 0 };
    item.peak = Math.max(item.peak, point.v);
    item.sum += point.v;
    item.count++;
    groups.set(key, item);
  }
  return [...groups].flatMap(([day, row]) =>
    row.count >= 216 ? [{ day, peak: row.peak, mean: row.sum / row.count }] : [],
  );
}

export function seasonalRank(days: ReturnType<typeof dailyPeaks>, now: number, zone?: string) {
  const current = days.filter(day => day.day < localDate(now, zone)).at(-1);
  if (!current || now - Date.parse(current.day) > 3 * DAY) return null;
  const date = Date.parse('2000-' + current.day.slice(5));
  const reference = days.filter(day => {
    const difference = Math.abs(Date.parse('2000-' + day.day.slice(5)) - date);
    return day.day < current.day && Math.min(difference, 366 * DAY - difference) <= 31 * DAY;
  });
  if (reference.length < 30) return null;
  const rank =
    reference.filter(day => day.peak < current.peak).length +
    0.5 * reference.filter(day => day.peak === current.peak).length;
  return {
    rank: (100 * rank) / reference.length,
    n: reference.length,
    t: Date.parse(current.day + 'T12:00:00Z'),
    peak: current.peak,
    station: 'mouth' as const,
  };
}
