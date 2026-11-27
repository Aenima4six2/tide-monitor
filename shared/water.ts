export type Point = { t: number; v: number };
export type Tide = Point & { type: 'H' | 'L'; extreme?: boolean };
export type BandPoint = Point & { low: number; high: number };
export type Feed = {
  state: 'current' | 'stale' | 'unavailable';
  fetchedAt: number | null;
  latest: number | null;
};
export type Advisory = {
  version?: string;
  id: string;
  event: string;
  headline: string;
  description: string;
  ends: number;
  url: string;
  sender?: string;
  area?: string;
  instruction?: string;
};
export type Weather = {
  t: number;
  windMph: number | null;
  gustMph: number | null;
  direction: number | null;
  onshoreHours: number | null;
  pressure: number | null;
  pressureChange: number | null;
  rain24: number | null;
  rainAhead: number | null;
};
export type Accuracy = {
  lead: number;
  count: number;
  mae: number;
  persistenceMae: number;
  tideMae: number;
  lowError: number;
  highError: number;
  coverage: number;
};
export type Window = {
  onset: number | null;
  peak: Point;
  end: number | null;
  possibleStart: number | null;
  possibleEnd: number | null;
};

export function nearest(points: Point[], t: number, tolerance: number): Point | null {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (points[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  const before = points[lo - 1];
  const after = points[lo];
  const best = !before || (after && after.t - t < t - before.t) ? after : before;
  return best && Math.abs(best.t - t) <= tolerance ? best : null;
}

export type WeatherStatement = {
  url: string;
  sent: number;
  event: string;
  headline: string;
  description: string;
  area: string;
  type: string;
};
