import type { ArchiveReading } from '../../shared/snapshots.ts';
import type { Point } from '../../shared/water.ts';
import { HOUR } from '../../shared/time.ts';

// Keep measured extrema and endpoints at their actual times, even after reducing a year of samples.
export function sampleReadings(rows: Iterable<Point>, gap: number, pinned: Set<number>) {
  const points: ArchiveReading[] = [];
  const width = 6 * HOUR;
  let bucket: Point[] = [];
  let breakBefore = false;

  function flush() {
    if (!bucket.length) return;
    let low = bucket[0],
      high = low;
    for (const point of bucket) {
      if (point.v < low.v) low = point;
      if (point.v > high.v) high = point;
    }
    for (const point of bucket) {
      if (
        point === bucket[0] ||
        point === bucket.at(-1) ||
        point === low ||
        point === high ||
        pinned.has(point.t)
      ) {
        points.push(breakBefore ? { ...point, breakBefore: true } : point);
        breakBefore = false;
      }
    }
    bucket = [];
  }
  for (const point of rows) {
    const previous = bucket.at(-1);
    if (previous) {
      const interrupted = point.t - previous.t > gap;
      if (interrupted || Math.floor(point.t / width) !== Math.floor(previous.t / width)) {
        flush();
        breakBefore = interrupted;
      }
    }
    bucket.push(point);
  }
  flush();
  return points;
}
