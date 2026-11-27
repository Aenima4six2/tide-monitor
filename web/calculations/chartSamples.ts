import type { ArchiveReading } from '../../shared/snapshots.ts';

type Sample = { x: number; y: number | null };

export function chartSamples(points: ArchiveReading[], start: number, end: number, gap?: number) {
  const data: Sample[] = [];
  for (const point of points) {
    if (point.t < start || point.t > end) continue;
    const previous = data.at(-1);
    if (previous && (point.breakBefore || (gap && point.t - previous.x > gap)))
      data.push({ x: (point.t + previous.x) / 2, y: null });
    data.push({ x: point.t, y: point.v });
  }
  return data;
}

export function isolatedRadius(data: Sample[], i: number) {
  return data[i]?.y != null && data[i - 1]?.y == null && data[i + 1]?.y == null ? 3 : 0;
}
