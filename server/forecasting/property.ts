import { HOUR } from '../../shared/time.ts';
import type { BandPoint, Point, Window } from '../../shared/water.ts';
import type { Report } from '../../shared/reports.ts';
import { nearest, quantile } from './model.ts';

export function reportReadingStart(reports: Pick<Report, 't' | 'peak'>[]) {
  return reports.reduce(
    (earliest, report) => Math.min(earliest, report.t, report.peak ?? report.t),
    Infinity,
  );
}

export function matchReports(reports: Omit<Report, 'gauge'>[], water: Point[]): Report[] {
  return reports.map(report => ({
    ...report,
    gauge: nearest(water, report.peak ?? report.t, 9 * 60_000),
  }));
}

export function propertyRisk(
  reports: Report[],
  water: Point[],
  forecast: BandPoint[],
  window: Window | null,
  now: number,
) {
  const target =
    window?.peak ??
    forecast
      .filter(point => point.t > now)
      .reduce<BandPoint | null>(
        (highest, point) => (!highest || point.v > highest.v ? point : highest),
        null,
      );
  if (!target || !forecast.some(point => point.t >= target.t + HOUR) || target.t < now + HOUR)
    return null;
  const local = forecast.find(point => point.t === target.t);
  if (!local) return null;
  const matched = new Map<number, { t: number; v: number; wet: number }>();
  for (const report of reports) {
    const time = report.peak ?? report.t;
    if (report.degree === 'unspecified' || !report.gauge || now - time < 12 * HOUR) continue;
    const neighbors = [-3, -2, -1, 0, 1, 2, 3].map(hour =>
      nearest(water, time + hour * HOUR, 9 * 60_000),
    );
    if (neighbors.some(point => !point)) continue;
    const peak = neighbors.reduce<Point>(
      (best, point) => (point && point.v > best.v ? point : best),
      report.gauge,
    );
    if (Math.abs(peak.t - time) > (report.degree === 'dry' ? 1 : 2) * HOUR) continue;
    const key = [...matched.keys()].find(t => Math.abs(peak.t - t) < 8 * HOUR) ?? peak.t;
    const wet = Number(report.degree !== 'dry');
    const previous = matched.get(key);
    if (!previous || wet > previous.wet) matched.set(key, { t: peak.t, v: peak.v, wet });
  }
  const rows = [...matched.values()].sort((a, b) => a.t - b.t);
  const split = Math.floor(rows.length * 0.7);
  const cutoff = rows[split]?.t ?? now;
  const train = rows.slice(0, split).filter(row => row.t < cutoff - 24 * HOUR);
  const test = rows.slice(split);
  const enoughClasses = (data: typeof rows, n: number) =>
    data.filter(row => row.wet).length >= n && data.filter(row => !row.wet).length >= n;
  if (!enoughClasses(train, 12) || !enoughClasses(test, 5)) return null;
  const base = train.reduce((sum, row) => sum + row.wet, 0) / train.length;
  const probability = (stage: number) => {
    const nearby = train.filter(row => Math.abs(row.v - stage) <= 0.3);
    return {
      p: (1 + nearby.reduce((sum, row) => sum + row.wet, 0)) / (2 + nearby.length),
      n: nearby.length,
    };
  };
  const validation = test.map(row => ({ ...row, ...probability(row.v) })).filter(row => row.n >= 6);
  if (!enoughClasses(validation, 5) || validation.length < test.length * 0.75) return null;
  const brier =
    validation.reduce((sum, row) => sum + (row.p - row.wet) ** 2, 0) / validation.length;
  const baseBrier =
    validation.reduce((sum, row) => sum + (base - row.wet) ** 2, 0) / validation.length;
  // Integrate a simple sensitivity range across the historical gauge-error band.
  const estimates = [local.low, local.v, local.high].map(probability);
  const samples = Math.min(...estimates.map(row => row.n));
  if (samples < 6 || brier >= baseBrier) return null;
  return {
    probability: (estimates[0].p + 2 * estimates[1].p + estimates[2].p) / 4,
    samples,
    tested: validation.length,
    brier,
    baseBrier,
  };
}

export function propertyRecovery(
  reports: Omit<Report, 'gauge'>[],
  water: Point[],
  threshold: number | null,
  window: Window | null,
  now: number,
) {
  if (threshold === null || !window?.end) return null;
  const examples: { t: number; lag: number }[] = [];
  for (const report of [...reports].reverse()) {
    if (
      report.degree === 'dry' ||
      !report.dry ||
      !report.peak ||
      report.dry - report.peak > 10 * HOUR
    )
      continue;
    const postPeak = water.filter(row => row.t >= report.peak! && row.t <= report.dry! + 2 * HOUR);
    if (
      postPeak.length < 3 ||
      postPeak.some((point, i) => i > 0 && point.t - postPeak[i - 1].t > 18 * 60_000)
    )
      continue;
    const crossing = postPeak.find(
      (point, i) => i > 0 && postPeak[i - 1].v >= threshold && point.v < threshold,
    );
    if (
      !crossing ||
      Math.abs(report.dry - crossing.t) > 6 * HOUR ||
      examples.some(row => Math.abs(row.t - crossing.t) < 10 * HOUR)
    )
      continue;
    examples.push({ t: crossing.t, lag: report.dry - crossing.t });
  }
  if (examples.length < 18) return null;
  examples.sort((a, b) => a.t - b.t);
  const split = Math.floor(examples.length * 0.65);
  const train = examples.slice(0, split).map(row => row.lag);
  const test = examples.slice(split).map(row => row.lag);
  const lag = quantile(train, 0.5);
  const mae = (correction: number) =>
    test.reduce((sum, value) => sum + Math.abs(value - correction), 0) / test.length;
  const error = mae(lag);
  if (error >= mae(0) || window.end + lag <= now) return null;
  return {
    t: window.end + lag,
    early: Math.max(now, window.end + quantile(train, 0.1)),
    late: window.end + quantile(train, 0.9),
    samples: examples.length,
    maeMinutes: Math.round(error / 60_000),
  };
}
