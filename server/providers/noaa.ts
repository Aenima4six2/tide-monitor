import { oldestReading } from '../storage/retention.ts';
import { localSources } from '../stations/local-profile.ts';
import type { Tide } from '../../shared/water.ts';
import { json, numeric, series, utc, dateUTC } from './readings.ts';
import { DAY } from '../../shared/time.ts';

const noaa = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';
const compact = (t: number) => dateUTC(t).replaceAll('-', '');
// CO-OPS uses inclusive UTC dates. Represent the covered dates as a half-open interval.
export const noaaDayCoverage = (start: number, end: number) => ({
  start: Math.floor(start / DAY) * DAY,
  end: (Math.floor(end / DAY) + 1) * DAY,
});
export type NoaaRow = { t: string; v: string; type?: 'H' | 'L'; f?: string; q?: string };
export type MonthlyRow = {
  year: string;
  month: string;
  MSL: string;
  highest: string;
  inferred: string;
};

export function waterLevels(rows: NoaaRow[]) {
  const accepted: NoaaRow[] = [];
  const rejected = new Set<number>();
  for (const row of rows) {
    const [first, flat, rate, limit] = row.f?.split(',') ?? [];
    // The first field counts sample outliers on preliminary rows and means inferred on verified rows.
    const flagged =
      (row.q === 'v' && first === '1') || flat === '1' || rate === '1' || limit === '1';
    if (flagged) {
      const t = utc(row.t);
      if (Number.isFinite(t)) rejected.add(t);
    } else {
      accepted.push(row);
    }
  }
  return {
    points: series(
      accepted.filter(row => !rejected.has(utc(row.t))),
      row => utc(row.t),
      row => row.v,
    ),
    rejected: [...rejected],
  };
}
export async function coops<T>(
  station: string,
  product: string,
  datum: string,
  start: number,
  end: number,
  interval?: string,
) {
  const result = await json<{ data?: T[]; predictions?: T[]; error?: { message: string } }>(
    noaa +
      '?' +
      new URLSearchParams({
        station,
        product,
        datum,
        begin_date: compact(start),
        end_date: compact(end),
        time_zone: 'gmt',
        application: 'TideMonitor',
        units: 'english',
        format: 'json',
        ...(interval ? { interval } : {}),
      }),
  );
  if (result.error) throw new Error(result.error.message);
  return result.data ?? result.predictions ?? [];
}

export async function tides(
  start: number,
  end: number,
  station = localSources().site.tideStationId,
  datum = 'MLLW',
): Promise<Tide[]> {
  const result = await coops<NoaaRow>(station, 'predictions', datum, start, end, 'hilo');
  return result
    .flatMap(row => {
      const v = numeric(row.v);
      const t = utc(row.t);
      return v === null || !Number.isFinite(t) || !row.type ? [] : [{ t, v, type: row.type }];
    })
    .sort((a, b) => a.t - b.t);
}

export async function reference(
  product: 'water_level' | 'predictions' | 'ofs_water_level',
  start: number,
  end: number,
) {
  const result = await referenceRows(product, start, end);
  return product === 'water_level'
    ? waterLevels(result).points
    : series(
        result,
        row => utc(row.t),
        row => row.v,
      );
}

function referenceRows(
  product: 'water_level' | 'predictions' | 'ofs_water_level',
  start: number,
  end: number,
) {
  return coops<NoaaRow>(
    localSources().reference,
    product,
    'NAVD',
    start,
    end,
    product === 'predictions' ? '6' : undefined,
  );
}

export async function referenceObservations(start: number, end: number) {
  return waterLevels(await referenceRows('water_level', start, end));
}

export async function monthlyMeans(station: string, datum: string) {
  const now = Date.now();
  const year = new Date(now).getUTCFullYear();
  const rows = await coops<MonthlyRow>(
    station,
    'monthly_mean',
    datum,
    Math.max(Date.UTC(year - 199, 0, 1), oldestReading()),
    now,
  );
  return rows.flatMap(row => {
    const v = numeric(row.MSL);
    return v === null || row.inferred !== '0'
      ? []
      : [{ month: `${row.year}-${row.month.padStart(2, '0')}`, v, high: numeric(row.highest) }];
  });
}

export function referenceMonthly() {
  return monthlyMeans(localSources().reference, 'NAVD');
}
