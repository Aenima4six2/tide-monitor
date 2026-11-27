import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';
import type { GroupSources, LocalSite } from '../../shared/stations.ts';

// A private deployment may group an MHHW stage gauge, a USGS gauge, and a NAVD88 reference.
export function makeProfile(p: {
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  stage: string;
  usgs: string;
  reference: string;
  tides: string;
  weather: string;
  legacySiteId?: string;
  timeSeriesId?: string;
}) {
  const required = ['name', 'region', 'stage', 'usgs', 'reference', 'tides', 'weather'] as const;
  if (
    !p ||
    required.some(key => typeof p[key] !== 'string' || !p[key].trim()) ||
    !/^[A-Z0-9]{5}$/.test(p.stage) ||
    !/^\d{8,15}$/.test(p.usgs) ||
    !/^\d{7}$/.test(p.reference) ||
    !/^[A-Z0-9]{7}$/.test(p.tides) ||
    !/^K[A-Z0-9]{3}$/.test(p.weather) ||
    (p.legacySiteId !== undefined &&
      (typeof p.legacySiteId !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(p.legacySiteId) ||
        /^(noaa|usgs)-/.test(p.legacySiteId))) ||
    (p.timeSeriesId !== undefined &&
      (typeof p.timeSeriesId !== 'string' || !p.timeSeriesId.trim())) ||
    !Number.isFinite(p.latitude) ||
    Math.abs(p.latitude) > 90 ||
    !Number.isFinite(p.longitude) ||
    Math.abs(p.longitude) > 180
  ) {
    throw new Error('Invalid LOCAL_STATIONS_JSON station information.');
  }
  const timezone = createRequire(import.meta.url)('tz-lookup')(p.latitude, p.longitude);
  const url = 'https://water.noaa.gov/gauges/' + p.stage;
  const site: LocalSite = {
    id: p.legacySiteId ?? 'local-' + p.stage,
    product: 'local',
    name: p.name,
    region: p.region,
    agency: 'NWS',
    stationId: p.stage,
    datum: 'MHHW',
    timezone,
    latitude: p.latitude,
    longitude: p.longitude,
    url,
    tideStationId: p.tides,
    timeSeriesId: p.timeSeriesId,
    sources: {
      stage: p.stage,
      usgs: p.usgs,
      reference: p.reference,
      tides: p.tides,
      weather: p.weather,
    },
    gauges: {
      mouth: {
        role: 'mouth',
        label: 'Creek entrance',
        detail: 'NWS · ' + p.stage,
        datum: 'MHHW',
        url,
        cadence: 6,
      },
      upstream: {
        role: 'upstream',
        label: 'Upstream gauge',
        detail: 'USGS · ' + p.usgs,
        datum: 'USGS gage datum',
        url: 'https://waterdata.usgs.gov/monitoring-location/USGS-' + p.usgs + '/',
        cadence: 15,
      },
      reference: {
        role: 'reference',
        label: 'Reference gauge',
        detail: 'NOAA CO-OPS · ' + p.reference,
        datum: 'NAVD88',
        url: 'https://tidesandcurrents.noaa.gov/stationhome.html?id=' + p.reference,
        cadence: 6,
      },
    },
  };
  return {
    site,
    timeSeriesId: p.timeSeriesId as string | undefined,
    usgs: String(p.usgs),
    reference: String(p.reference),
    weather: String(p.weather),
  };
}

export const localProfile = process.env.LOCAL_STATIONS_JSON
  ? makeProfile(JSON.parse(process.env.LOCAL_STATIONS_JSON))
  : null;
if (localProfile?.site.sources) {
  localProfile.site.archiveSources = {
    ...localProfile.site.sources,
    siteId: localProfile.site.id,
    timeSeriesId: localProfile.timeSeriesId,
  };
}
type Profile = ReturnType<typeof makeProfile>;
const context = new AsyncLocalStorage<Profile>();
const active = new Map<string, { version: string; profile: Profile }>();

export function withLocalSite<T>(owner: string, site: LocalSite, work: () => T): T {
  if (!site.sourceRevision && localProfile?.site.id === site.id)
    return context.run(localProfile, work);
  const sources = site.sources;
  if (!sources) throw new Error('Missing station group sources');
  const version = site.id + '/' + site.sourceRevision;
  let entry = active.get(owner);
  if (entry?.version !== version) {
    const profile = {
      site,
      usgs: sources.usgs,
      reference: sources.reference,
      weather: sources.weather,
      timeSeriesId: site.timeSeriesId,
    };
    entry = { version, profile };
    active.set(owner, entry);
  }
  return context.run(entry.profile, work);
}
export function localSources() {
  const profile = context.getStore() ?? localProfile;
  if (!profile) throw new Error('Choose a station group first.');
  return profile;
}

function feedSource(key: string, sources: GroupSources, series?: string) {
  if (['upstream', 'upstreamDaily', 'flow'].includes(key))
    return 'usgs/' + sources.usgs + '/' + (series ?? '');
  if (['reference', 'referenceModel', 'referenceTide', 'monthly'].includes(key))
    return 'noaa/' + sources.reference;
  if (['tides', 'tidesCoverage', 'astronomicalBaseline'].includes(key))
    return 'tides/' + sources.tides;
  if (key === 'weather') return 'weather/' + sources.weather + '/' + sources.stage;
  return 'nws/' + sources.stage;
}

export function localKey(key: string) {
  const { site, timeSeriesId } = localSources();
  const source = feedSource(key, site.sources!, timeSeriesId);
  // Keep historical readings addressable after an existing group is saved in the UI.
  const archive = site.archiveSources;
  if (archive && feedSource(key, archive, archive.timeSeriesId) === source)
    return [
      archive.siteId,
      archive.usgs,
      archive.reference,
      archive.tides,
      archive.weather,
      key,
    ].join('/');
  if (key === 'mouth') return 'nws-' + site.stationId + '/' + site.datum;
  return 'group-feed/' + source + '/' + key;
}
