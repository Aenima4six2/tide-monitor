import { sampleReadings } from '../monitoring/observedArchive.ts';
import { reports } from './reports.ts';
import type { Point } from '../../shared/water.ts';
import type { StationHistory } from '../../shared/snapshots.ts';
import { DAY, localDate } from '../../shared/time.ts';
import { oldestReading } from './retention.ts';
import { db } from './database.ts';

export function saveLevels(
  station: string,
  points: Point[],
  archived = false,
  rejected: number[] = [],
) {
  const cutoff = oldestReading();
  const insert = db.prepare(
    archived
      ? 'INSERT OR IGNORE INTO levels VALUES (?, ?, ?)'
      : 'INSERT INTO levels VALUES (?, ?, ?) ON CONFLICT(station,t) DO UPDATE SET v=excluded.v',
  );
  db.exec('BEGIN');
  try {
    if (rejected.length) {
      const remove = db.prepare('DELETE FROM levels WHERE station=? AND t=?');
      for (const t of rejected) remove.run(station, t);
    }
    for (const point of points) if (point.t >= cutoff) insert.run(station, point.t, point.v);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function levels(station: string, start = 0, end = Date.now() + 120_000): Point[] {
  return db
    .prepare('SELECT t,v FROM levels WHERE station = ? AND t BETWEEN ? AND ? ORDER BY t')
    .all(station, Math.max(start, oldestReading()), end) as Point[];
}

export function monthlyLevels(station: string) {
  return db
    .prepare(`SELECT strftime('%Y-%m',t/1000,'unixepoch') AS month, AVG(v) AS v, MAX(v) AS high,
      COUNT(DISTINCT date(t/1000,'unixepoch')) AS days FROM levels WHERE station=? AND t>=? GROUP BY month ORDER BY month`)
    .all(station, oldestReading()) as StationHistory['monthly'];
}

function nextLocalMidnight(from: number, day: string, zone: string) {
  const expected = from + DAY;
  if (localDate(expected - 1, zone) === day && localDate(expected, zone) !== day) return expected;
  // The first interval can be partial, and UTC offsets can change within a day.
  let left = from,
    right = expected + DAY;
  while (right - left > 1) {
    const mid = Math.floor((left + right) / 2);
    if (localDate(mid, zone) === day) left = mid;
    else right = mid;
  }
  return right;
}

export function dailyLevels(station: string, start: number, now: number, zone: string) {
  const firstDay = localDate(start, zone);
  const readings = db.prepare('SELECT t,v FROM levels WHERE station=? AND t>=? AND t<? ORDER BY t');
  readings.setReturnArrays(true);
  const days = new Map<string, { sum: number; high: number; count: number }>();
  let from = Math.max(start - DAY, oldestReading());
  while (from <= now) {
    const day = localDate(from, zone);
    const next = nextLocalMidnight(from, day, zone);
    const fullDay = next === from + DAY && localDate(from - 1, zone) !== day;
    const rows = readings.all(station, from, Math.min(next, now + 1)) as unknown as [
      number,
      number,
    ][];
    for (const [t, v] of rows) {
      // Some clock rollbacks briefly cross midnight twice. Resolve every sample
      // in a partial or irregular day, retaining chronological sums for rounding.
      const key = fullDay ? day : localDate(t, zone);
      if (key < firstDay) continue;
      const bucket = days.get(key);
      if (bucket) {
        bucket.sum += v;
        bucket.count++;
        bucket.high = Math.max(bucket.high, v);
      } else days.set(key, { sum: v, count: 1, high: v });
    }
    from = next;
  }
  return Array.from(days, ([day, row]) => ({
    t: Date.parse(day),
    v: row.sum / row.count,
    high: row.high,
  }));
}

export function observedArchive(
  owner: string,
  site: string,
  key: string,
  start: number,
  end: number,
  gap: number,
) {
  const pinned = new Set<number>();
  for (const report of reports(owner, site)) {
    if (report.conditions) {
      for (const reading of report.conditions.readings)
        if (reading.observed) pinned.add(reading.observed.t);
    } else if (report.t >= start && report.t <= end) {
      // Legacy logs match the nearest gauge reading within nine minutes.
      for (const point of levels(key, report.t - 9 * 60_000, report.t + 9 * 60_000))
        pinned.add(point.t);
    }
  }
  return sampleReadings(readingBatches(key, Math.max(start, oldestReading()), end), gap, pinned);
}

function* readingBatches(station: string, start: number, end: number): Iterable<Point> {
  const query = db.prepare('SELECT t,v FROM levels WHERE station=? AND t>=? AND t<? ORDER BY t');
  query.setReturnArrays(true);
  // Batch the native SQLite calls while keeping a year's raw samples out of memory.
  for (let from = start; from <= end; from += 7 * DAY) {
    const rows = query.all(station, from, Math.min(from + 7 * DAY, end + 1)) as unknown as [
      number,
      number,
    ][];
    for (const [t, v] of rows) yield { t, v };
  }
}
