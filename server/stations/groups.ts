import { randomUUID } from 'node:crypto';
import { groupRoles, roleLabels } from '../../shared/stations.ts';
import type {
  GroupRole,
  GroupSources,
  LocalSite,
  Site,
  StationOption,
} from '../../shared/stations.ts';
import { json } from '../providers/readings.ts';
import { localProfile, makeProfile } from './local-profile.ts';
import { coastalGroupOptions, hasReferenceDatum, resolveSite, searchStations } from './catalog.ts';
import { savedGroup } from '../storage/station-groups.ts';

const formats: Record<GroupRole, RegExp> = {
  stage: /^[A-Z0-9]{5}$/,
  usgs: /^\d{8,15}$/,
  reference: /^\d{7}$/,
  tides: /^[A-Z0-9]{7}$/,
  weather: /^K[A-Z0-9]{3}$/,
};
type WeatherStation = { properties: { stationIdentifier: string; name: string } };
function weatherResult({ properties }: WeatherStation): StationOption {
  return {
    id: properties.stationIdentifier,
    stationId: properties.stationIdentifier,
    name: properties.name,
    agency: 'NWS weather',
    region: '',
  };
}
async function weatherById(id: string) {
  const entry = await json<WeatherStation>('https://api.weather.gov/stations/' + id);
  return entry.properties?.stationIdentifier === id ? weatherResult(entry) : null;
}
export async function groupOptions(role: GroupRole, query: string, stage: string) {
  if (role === 'reference' || role === 'tides') return coastalGroupOptions(role, query);
  if (role !== 'weather')
    return (await searchStations(query, role === 'stage' ? 'nws' : 'usgs')).rows;
  if (formats.weather.test(query.toUpperCase())) {
    const station = await weatherById(query.toUpperCase());
    return station ? [station] : [];
  }
  if (!formats.stage.test(stage)) return [];
  const primary =
    stage === localProfile?.site.stationId ? localProfile.site : await resolveSite('nws-' + stage);
  if (!primary) return [];
  const point = await json<{ properties: { observationStations: string } }>(
    'https://api.weather.gov/points/' +
      primary.latitude.toFixed(4) +
      ',' +
      primary.longitude.toFixed(4),
  );
  const url = new URL(point.properties.observationStations);
  if (url.origin !== 'https://api.weather.gov') throw new Error('Invalid weather directory');
  const rows = await json<{ features: WeatherStation[] }>(url.href);
  return rows.features
    .filter(row => formats.weather.test(row.properties.stationIdentifier))
    .map(weatherResult)
    .filter(row => (row.name + ' ' + row.id).toLowerCase().includes(query.toLowerCase()))
    .slice(0, 30);
}

export async function buildGroup(
  owner: string,
  current: Site | null,
  input: unknown,
  name: unknown,
): Promise<LocalSite | string> {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100)
    return 'Enter a group name of up to 100 characters.';
  if (!input || typeof input !== 'object') return 'Choose the sources for this group.';
  const values = input as GroupSources;
  for (const role of groupRoles)
    if (typeof values[role] !== 'string' || !formats[role].test(values[role]))
      return 'Choose a valid station for ' + roleLabels[role] + '.';
  const anchor = 'nws-' + values.stage;
  const deployment = localProfile?.site.stationId === values.stage ? localProfile.site : null;
  const id =
    current?.stationId === values.stage &&
    (current.product === 'local' || current.product === 'nws')
      ? current.id
      : (deployment?.id ?? anchor);
  const previous = savedGroup(owner, id) ?? (deployment?.id === id ? deployment : null);
  const primary = previous ?? (await resolveSite(anchor));
  if (!primary || primary.datum !== 'MHHW')
    return 'The primary gauge must publish NWS water levels in feet above MHHW.';
  let timeSeriesId = previous?.timeSeriesId;
  if (previous?.sources?.usgs !== values.usgs) {
    const upstream = await resolveSite('usgs-' + values.usgs);
    if (upstream?.product !== 'usgs')
      return 'Choose a USGS gauge with an active gage-height series in feet.';
    timeSeriesId = upstream.timeSeriesId;
  }
  if (
    previous?.sources?.reference !== values.reference &&
    !(await hasReferenceDatum(values.reference))
  )
    return 'Choose a NOAA reference station with measured water levels in NAVD88.';
  if (
    previous?.sources?.tides !== values.tides &&
    !(await coastalGroupOptions('tides', values.tides)).some(row => row.stationId === values.tides)
  )
    return 'Choose a NOAA station that publishes tide predictions.';
  if (previous?.sources?.weather !== values.weather && !(await weatherById(values.weather)))
    return 'Choose an NWS weather observation station.';
  const { site } = makeProfile({
    ...values,
    name: name.trim(),
    legacySiteId: id,
    latitude: primary.latitude,
    longitude: primary.longitude,
    region: primary.region,
    timeSeriesId,
  });
  site.archiveSources = previous?.archiveSources;
  site.sourceRevision = randomUUID();
  return site;
}
