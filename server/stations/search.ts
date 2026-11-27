import { DAY } from '../../shared/time.ts';
import type { StationOption } from '../../shared/stations.ts';
import { cache, cached } from '../storage/cache.ts';
import { json, numeric } from '../providers/readings.ts';
import { usgsRows } from '../providers/usgs.ts';

// Each national index is fetched once per refresh and shared across concurrent searches.
export function catalogIndex<T>(
  key: string,
  fetchRows: () => Promise<T[]>,
  legacy?: () => T[] | undefined,
) {
  let current: Promise<T[]> | undefined;
  let expires = 0;
  return () => {
    if (!current || expires <= Date.now()) {
      expires = Date.now() + DAY;
      current = load();
    }
    return current;
  };
  async function load() {
    const old = cached<T[]>(key);
    if (old && Date.now() - old.t < DAY) return old.value;
    try {
      const rows = await fetchRows();
      if (!rows.length) throw new Error('Empty station catalog');
      cache(key, rows);
      return rows;
    } catch (error) {
      expires = Date.now() + 30_000;
      const fallback = old?.value ?? legacy?.();
      if (fallback?.length) return fallback;
      throw error;
    }
  }
}
export const nwsIndex = catalogIndex<StationOption>('nws-stage-directory', async () => {
  const endpoint =
    'https://mapservices.weather.noaa.gov/eventdriven/rest/services/water/riv_gauges/MapServer/0/query';
  const rows: StationOption[] = [];
  let offset = 0;
  for (;;) {
    const params = new URLSearchParams({
      f: 'json',
      where: "units='ft'",
      outFields: 'gaugelid,waterbody,location,state,wfo',
      returnGeometry: 'false',
      orderByFields: 'objectid',
      resultOffset: String(offset),
      resultRecordCount: '10000',
    });
    const page = await json<{
      features: {
        attributes: {
          gaugelid: string;
          waterbody: string;
          location: string;
          state: string;
          wfo: string;
        };
      }[];
      exceededTransferLimit?: boolean;
    }>(endpoint + '?' + params);
    for (const { attributes: r } of page.features) {
      if (!/^[A-Z0-9]{5}$/i.test(r.gaugelid)) continue;
      const name = [r.waterbody, r.location].filter(Boolean).join(' · ');
      rows.push({
        id: 'nws-' + r.gaugelid.toUpperCase(),
        name: name || r.gaugelid,
        region: r.state ?? '',
        code: r.wfo,
        agency: 'NWS river gauge',
        stationId: r.gaugelid.toUpperCase(),
      });
    }
    if (!page.exceededTransferLimit || !page.features.length) break;
    offset += page.features.length;
  }
  return rows;
});

export async function findUSGS(query: string): Promise<StationOption[]> {
  const params = new URLSearchParams({
    q: query.replace(/^usgs[-\s]+(?=\d{8,15}$)/i, ''),
    f: 'json',
    limit: '60',
    agency_code: 'USGS',
    properties: 'monitoring_location_name,state_name',
  });
  if (process.env.USGS_API_KEY) params.set('api_key', process.env.USGS_API_KEY);
  const places = await json<{
    features: {
      id: string;
      properties: { monitoring_location_name: string; state_name: string };
    }[];
  }>('https://api.waterdata.usgs.gov/ogcapi/v1/collections/monitoring-locations/items?' + params);
  const candidates = places.features.filter(row => /^USGS-\d{8,15}$/.test(row.id));
  if (!candidates.length) return [];
  // Name search includes historic and non-stage sites. Offer the same readable series that selection accepts.
  const rows = await usgsRows('latest-continuous', {
    parameter_code: '00065',
    filter:
      'monitoring_location_id IN (' + candidates.map(row => "'" + row.id + "'").join(',') + ')',
  });
  const counts = new Map<string, number>();
  for (const row of rows)
    if (row.unit_of_measure === 'ft' && numeric(row.value) !== null) {
      counts.set(row.monitoring_location_id, (counts.get(row.monitoring_location_id) ?? 0) + 1);
    }
  return candidates
    .filter(row => counts.get(row.id) === 1)
    .map(({ id, properties }) => ({
      id: id.toLowerCase(),
      stationId: id.slice(5),
      name: properties.monitoring_location_name,
      region: properties.state_name,
      agency: 'USGS',
    }));
}
