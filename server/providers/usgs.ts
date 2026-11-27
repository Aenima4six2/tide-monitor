import { oldestReading } from '../storage/retention.ts';
import { localSources } from '../stations/local-profile.ts';
import { json, numeric, series } from './readings.ts';

const usgs = 'https://api.waterdata.usgs.gov/ogcapi/v1/collections/';
type Collection<T> = {
  features: { id: string; properties: T }[];
  links: { href: string; rel: string }[];
};
type WaterRow = {
  monitoring_location_id: string;
  time: string;
  value: string;
  unit_of_measure: string;
  time_series_id: string;
};
async function usgsFeatures<T>(collection: string, options: Record<string, string>) {
  let url: string | undefined =
    usgs +
    collection +
    '/items?' +
    new URLSearchParams({
      f: 'json',
      limit: '10000',
      ...options,
      ...(process.env.USGS_API_KEY ? { api_key: process.env.USGS_API_KEY } : {}),
    });
  const rows: Collection<T>['features'] = [];
  while (url) {
    const result: Collection<T> = await json(url);
    rows.push(...result.features);
    url = result.links.find(link => link.rel === 'next')?.href;
    if (url && new URL(url).origin !== new URL(usgs).origin)
      throw new Error('Unexpected USGS pagination host');
  }
  return rows;
}

export async function usgsRows(collection: string, options: Record<string, string>) {
  return (await usgsFeatures<WaterRow>(collection, options)).map(feature => feature.properties);
}

export async function upstreamObserved(start: number, end: number) {
  const { usgs, timeSeriesId } = localSources();
  const rows = await usgsRows('continuous', {
    monitoring_location_id: 'USGS-' + usgs,
    parameter_code: '00065',
    ...(timeSeriesId ? { time_series_id: timeSeriesId } : {}),
    datetime: `${new Date(start).toISOString()}/${new Date(end).toISOString()}`,
  });
  if (new Set(rows.map(row => row.time_series_id)).size > 1)
    throw new Error('Choose the upstream gage-height timeSeriesId in LOCAL_STATIONS_JSON.');
  return series(
    rows.filter(row => row.unit_of_measure === 'ft'),
    row => Date.parse(row.time),
    row => row.value,
  );
}

export async function dailyGageHeight(stationId: string, continuousId?: string) {
  const options = {
    monitoring_location_id: 'USGS-' + stationId,
    parameter_code: '00065',
    statistic_id: '00003',
  };
  let dailyId: string | undefined;
  if (continuousId) {
    const candidates = await usgsFeatures<{
      parent_time_series_id: string;
      unit_of_measure: string;
    }>('time-series-metadata', options);
    const matching = candidates.filter(
      ({ properties }) =>
        properties.parent_time_series_id === continuousId && properties.unit_of_measure === 'ft',
    );
    if (!matching.length) return [];
    if (matching.length !== 1)
      throw new Error('More than one matching USGS daily gage-height series');
    dailyId = matching[0].id;
  }
  const cutoff = oldestReading();
  const rows = await usgsRows('daily', {
    ...options,
    ...(dailyId ? { time_series_id: dailyId } : {}),
    ...(cutoff ? { datetime: new Date(cutoff).toISOString().slice(0, 10) + '/..' } : {}),
  });
  const data = rows.filter(
    row => row.unit_of_measure === 'ft' && (!dailyId || row.time_series_id === dailyId),
  );
  if (new Set(data.map(row => row.time_series_id)).size > 1)
    throw new Error('More than one USGS daily gage-height series');
  const days = new Map<string, number>();
  for (const row of data) {
    const value = numeric(row.value);
    const day = row.time.slice(0, 10);
    if (value !== null && /^\d{4}-\d{2}-\d{2}$/.test(day)) days.set(day, value);
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, value]) => ({ day, value }));
}

export function upstreamDaily() {
  const { usgs, timeSeriesId } = localSources();
  return dailyGageHeight(usgs, timeSeriesId);
}

export async function creekFlow() {
  const rows = await usgsRows('latest-continuous', {
    monitoring_location_id: 'USGS-' + localSources().usgs,
    parameter_code: '72137',
    limit: '5',
  });
  const discharge = rows.filter(row => row.unit_of_measure === 'ft^3/s');
  if (new Set(discharge.map(row => row.time_series_id)).size > 1)
    throw new Error('More than one USGS tidally filtered discharge series');
  return (
    discharge
      .flatMap(row => {
        const t = Date.parse(row.time);
        const v = numeric(row.value, -Infinity);
        return Number.isFinite(t) && v !== null ? [{ t, v }] : [];
      })
      .sort((a, b) => a.t - b.t)
      .at(-1) ?? null
  );
}
