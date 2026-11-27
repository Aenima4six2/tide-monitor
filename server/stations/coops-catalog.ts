import type { Site } from '../../shared/stations.ts';
import { json } from '../providers/readings.ts';
import { cache, cached } from '../storage/cache.ts';
import { catalogIndex } from './search.ts';
import { DAY } from '../../shared/time.ts';

export type NOAAEntry = {
  id: string;
  name: string;
  state: string;
  lat: number;
  lng: number;
  greatlakes?: boolean;
  type?: 'R' | 'S';
};

const coopsMetadata = 'https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations';
const noaaDirectory = (type: 'waterlevels' | 'tidepredictions') =>
  catalogIndex<NOAAEntry>(
    'coops-directory/' + type,
    async () =>
      (await json<{ stations: NOAAEntry[] }>(coopsMetadata + '.json?type=' + type)).stations,
    () =>
      cached<{ gauges: NOAAEntry[]; tides: NOAAEntry[] }>('noaa-directory')?.value[
        type === 'waterlevels' ? 'gauges' : 'tides'
      ],
  );
export const waterStations = noaaDirectory('waterlevels');
export const tideStations = noaaDirectory('tidepredictions');

const datumKey = (stationId: string) => 'coops-datums/' + stationId;
export async function datumNames(stationId: string) {
  const key = datumKey(stationId);
  const known = cached<string[]>(key);
  if (known && Date.now() - known.t < DAY) return known.value;
  const meta = await json<{ datums: { name: string }[] | null }>(
    `${coopsMetadata}/${stationId}/datums.json`,
  );
  const names = (meta.datums ?? []).map(row => row.name);
  cache(key, names);
  return names;
}

export function tideCapability(tides: NOAAEntry[], stationId: string, datum: string) {
  const type = tides.find(row => row.id === stationId)?.type;
  return type === 'R' ? 'H' : type === 'S' && datum === 'MLLW' ? 'S' : undefined;
}

export function coastalSite(site: Site, tides?: NOAAEntry[], gauges?: NOAAEntry[]): Site {
  if (site.product !== 'noaa') return site;
  const known = tides ?? cached<NOAAEntry[]>('coops-directory/tidepredictions')?.value;
  const observed = gauges ?? cached<NOAAEntry[]>('coops-directory/waterlevels')?.value;
  const prediction = known
    ? tideCapability(known, site.stationId, site.datum)
    : site.prediction === 'S' && site.datum !== 'MLLW'
      ? undefined
      : site.prediction;
  const canObserve =
    site.predictionOnly &&
    observed?.some(row => row.id === site.stationId) &&
    cached<string[]>(datumKey(site.stationId))?.value.includes(site.datum);
  const predictionOnly = canObserve ? false : site.predictionOnly;
  return prediction === site.prediction && predictionOnly === site.predictionOnly
    ? site
    : { ...site, prediction, predictionOnly };
}

export async function refreshCoastalSite(site: Site): Promise<Site> {
  if (site.product !== 'noaa') return site;
  const [tides, gauges] = await Promise.all([
    tideStations().catch(() => undefined),
    waterStations().catch(() => undefined),
  ]);
  const observed = gauges ?? cached<NOAAEntry[]>('coops-directory/waterlevels')?.value;
  if (site.predictionOnly && observed?.some(row => row.id === site.stationId))
    await datumNames(site.stationId).catch(() => {});
  return coastalSite(site, tides, gauges);
}
