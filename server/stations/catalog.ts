import type { StationSearchResult } from '../../shared/stations.ts';
import { createRequire } from 'node:module';
import type { Site, StationOption } from '../../shared/stations.ts';
import { json, numeric } from '../providers/readings.ts';
import { nwps, nwsStage } from '../providers/nwps.ts';
import { usgsRows } from '../providers/usgs.ts';
import { cache, cached } from '../storage/cache.ts';
import { currentSite } from '../storage/settings.ts';
import { saveLevels } from '../storage/levels.ts';
import { randomUUID } from 'node:crypto';
import { savedGroup, saveGroup } from '../storage/station-groups.ts';
import { localProfile } from './local-profile.ts';
import { nwsIndex, findUSGS } from './search.ts';
import { rankStations } from '../../shared/stationSearch.ts';
import { levelKey } from '../monitoring/station.ts';
import {
  coastalSite,
  datumNames,
  refreshCoastalSite,
  tideCapability,
  tideStations,
  waterStations,
} from './coops-catalog.ts';
import type { NOAAEntry } from './coops-catalog.ts';

const timezone = createRequire(import.meta.url)('tz-lookup') as (
  latitude: number,
  longitude: number,
) => string;
const usgsLocations =
  'https://api.waterdata.usgs.gov/ogcapi/v1/collections/monitoring-locations/items/';
export function selectedSite(owner: string) {
  const saved = currentSite(owner);
  if (saved?.product === 'local') {
    const group = savedGroup(owner, saved.id);
    if (group) return group;
    if (localProfile?.site.id !== saved.id) return null;
    const imported = { ...localProfile.site, sourceRevision: randomUUID() };
    saveGroup(owner, imported);
    return imported;
  }
  return saved ? coastalSite(saved) : null;
}

const regions: Record<string, string> = {
  AK: 'Alaska',
  AL: 'Alabama',
  AS: 'American Samoa',
  CA: 'California',
  CT: 'Connecticut',
  DC: 'District of Columbia',
  DE: 'Delaware',
  FL: 'Florida',
  GA: 'Georgia',
  GU: 'Guam',
  HI: 'Hawaii',
  IL: 'Illinois',
  IN: 'Indiana',
  LA: 'Louisiana',
  MA: 'Massachusetts',
  MD: 'Maryland',
  ME: 'Maine',
  MI: 'Michigan',
  MN: 'Minnesota',
  MS: 'Mississippi',
  NC: 'North Carolina',
  NH: 'New Hampshire',
  NJ: 'New Jersey',
  NY: 'New York',
  OH: 'Ohio',
  OR: 'Oregon',
  PA: 'Pennsylvania',
  PR: 'Puerto Rico',
  RI: 'Rhode Island',
  SC: 'South Carolina',
  TX: 'Texas',
  VA: 'Virginia',
  VI: 'US Virgin Islands',
  WA: 'Washington',
  WI: 'Wisconsin',
};
export async function hasReferenceDatum(stationId: string) {
  const station = (await waterStations()).find(row => row.id === stationId);
  return (
    station !== undefined && !station.greatlakes && (await datumNames(stationId)).includes('NAVD88')
  );
}
function coastalOption(station: NOAAEntry, predictions = false): StationOption {
  return {
    id: 'noaa-' + station.id,
    stationId: station.id,
    name: station.name,
    region: regions[station.state] ?? station.state,
    code: station.state,
    agency: predictions ? 'NOAA tide predictions' : 'NOAA CO-OPS',
  };
}
function configuredStations(): StationOption[] {
  if (!localProfile) return [];
  const { id, stationId, name, region, agency } = localProfile.site;
  return [{ id, stationId, name, region, agency }];
}
export async function catalog() {
  const rows = await waterStations().catch(error => {
    if (!localProfile) throw error;
    return [];
  });
  return [
    ...configuredStations(),
    ...rows
      .map(row => coastalOption(row))
      .sort((a, b) => a.region.localeCompare(b.region) || a.name.localeCompare(b.name)),
  ];
}
export async function searchStations(query: string, source: string): Promise<StationSearchResult> {
  if (source === 'usgs')
    return { rows: query.length >= 3 ? await findUSGS(query) : [], unavailable: [] };
  if (source === 'nws') {
    const rows = (await nwsIndex()).map(row => ({
      ...row,
      code: [row.region, row.code].join(' '),
      region: regions[row.region] ?? row.region,
    }));
    return { rows: rankStations(rows, query), unavailable: [] };
  }
  const [observed, predicted] = await Promise.allSettled([waterStations(), tideStations()]);
  const rows = configuredStations();
  const gauges = observed.status === 'fulfilled' ? observed.value : [];
  rows.push(...gauges.map(row => coastalOption(row)));
  if (query && predicted.status === 'fulfilled') {
    const ids = new Set(gauges.map(row => row.id));
    rows.push(
      ...predicted.value.filter(row => !ids.has(row.id)).map(row => coastalOption(row, true)),
    );
  }
  return {
    rows: query ? rankStations(rows, query) : rows.slice(0, 70),
    unavailable: [
      ...(observed.status === 'rejected' ? ['NOAA water levels'] : []),
      ...(predicted.status === 'rejected' ? ['NOAA tides'] : []),
    ],
  };
}

export async function coastalGroupOptions(role: 'reference' | 'tides', query: string) {
  const predictions = role === 'tides';
  const rows = await (predictions ? tideStations() : waterStations());
  return rankStations(
    rows
      .filter(row => (predictions ? Boolean(row.type) : !row.greatlakes))
      .map(row => coastalOption(row, predictions)),
    query,
  );
}

export async function resolveSite(id: string): Promise<Site | null> {
  if (id === localProfile?.site.id) return localProfile.site;
  if (!/^(noaa-[A-Z0-9]{7}|usgs-\d{8,15}|nws-[A-Z0-9]{5})$/.test(id)) return null;
  const old = cached<Site>('station/' + id);
  // Refresh product support while preserving the datum attached to saved thresholds and logs.
  if (old) return refreshCoastalSite(old.value);
  let result: Site;
  if (/^noaa-[A-Z0-9]{7}$/.test(id)) {
    const stationId = id.slice(5);
    const [water, prediction] = await Promise.allSettled([waterStations(), tideStations()]);
    const gauges = water.status === 'fulfilled' ? water.value : [];
    const tides = prediction.status === 'fulfilled' ? prediction.value : [];
    const gauge = gauges.find(row => row.id === stationId);
    const tide = tides.find(row => row.id === stationId);
    const station = gauge ?? tide;
    if (!station) {
      if (water.status === 'rejected') throw water.reason;
      if (prediction.status === 'rejected') throw prediction.reason;
      return null;
    }
    if (!gauge && !tideCapability(tides, stationId, 'MLLW')) return null;
    let datum: string | undefined = 'MLLW';
    if (gauge?.greatlakes) datum = 'IGLD';
    else if (gauge) {
      const names = new Set(await datumNames(stationId));
      const choices = tide?.type === 'S' ? ['MLLW', 'NAVD88', 'STND'] : ['NAVD88', 'MLLW', 'STND'];
      datum = choices.find(name => names.has(name));
    }
    if (!datum) return null;
    result = {
      id,
      name: station.name,
      region: regions[station.state] ?? station.state,
      agency: 'NOAA CO-OPS',
      stationId,
      datum,
      prediction: tideCapability(tides, stationId, datum),
      timezone: timezone(station.lat, station.lng),
      latitude: station.lat,
      longitude: station.lng,
      url: gauge
        ? `https://tidesandcurrents.noaa.gov/stationhome.html?id=${stationId}`
        : `https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=${stationId}`,
      product: 'noaa',
      predictionOnly: !gauge,
    };
  } else if (id.startsWith('nws-')) {
    const stationId = id.slice(4);
    const meta = await json<{
      lid: string;
      name: string;
      latitude: number;
      longitude: number;
      state: { name: string };
    }>(nwps + stationId);
    if (
      meta.lid !== stationId ||
      !meta.name ||
      !Number.isFinite(meta.latitude) ||
      !Number.isFinite(meta.longitude)
    )
      return null;
    const stage = await nwsStage(stationId);
    if (!stage || !stage.points.length) return null;
    result = {
      id,
      stationId,
      product: 'nws',
      agency: 'NWS',
      name: meta.name,
      region: meta.state.name,
      datum: stage.datum,
      latitude: meta.latitude,
      longitude: meta.longitude,
      timezone: timezone(meta.latitude, meta.longitude),
      url: 'https://water.noaa.gov/gauges/' + stationId,
    };
    saveLevels(levelKey(result), stage.points);
    cache(levelKey(result) + '/obs', null);
  } else if (/^usgs-\d{8,15}$/.test(id)) {
    const stationId = id.slice(5);
    const monitoringId = 'USGS-' + stationId;
    const [station, available] = await Promise.all([
      json<{
        properties: { monitoring_location_name: string; state_name: string };
        geometry: { coordinates: [number, number] };
      }>(usgsLocations + monitoringId + '?f=json').catch(() => null),
      usgsRows('latest-continuous', {
        monitoring_location_id: monitoringId,
        parameter_code: '00065',
        limit: '10',
      }),
    ]);
    const latest = available
      .filter(row => row.unit_of_measure === 'ft' && numeric(row.value) !== null)
      .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
    if (!station || !latest.length || latest.length > 1) return null;
    const [longitude, latitude] = station.geometry.coordinates;
    result = {
      id,
      name: station.properties.monitoring_location_name,
      region: station.properties.state_name,
      agency: 'USGS',
      stationId,
      datum: 'USGS gage datum',
      timezone: timezone(latitude, longitude),
      latitude,
      longitude,
      url: `https://waterdata.usgs.gov/monitoring-location/${monitoringId}/`,
      product: 'usgs',
      timeSeriesId: latest[0].time_series_id,
    };
  } else return null;
  cache('station/' + id, result);
  return result;
}
