export type Station = 'mouth' | 'upstream' | 'reference';
export type LocalGauge = {
  role: Station;
  label: string;
  detail: string;
  datum: string;
  url: string;
  cadence: number;
};
type StationInfo = {
  id: string;
  name: string;
  region: string;
  agency: string;
  stationId: string;
  datum: string;
  timezone: string;
  latitude: number;
  longitude: number;
  url: string;
  prediction?: 'H' | 'S';
  timeSeriesId?: string;
  predictionOnly?: boolean;
};
export const groupRoles = ['stage', 'usgs', 'reference', 'tides', 'weather'] as const;
export type GroupRole = (typeof groupRoles)[number];
export type GroupSources = Record<GroupRole, string>;
export const roleLabels: Record<GroupRole, string> = {
  stage: 'Primary water level',
  usgs: 'Upstream water level and flow',
  reference: 'Reference water level',
  tides: 'Tide predictions',
  weather: 'Weather observations',
};
export type LocalSite = StationInfo & {
  product: 'local';
  gauges: Record<Station, LocalGauge>;
  tideStationId: string;
  sources?: GroupSources;
  sourceRevision?: string;
  archiveSources?: GroupSources & { siteId: string; timeSeriesId?: string };
};
export type Site = LocalSite | (StationInfo & { product: 'noaa' | 'usgs' | 'nws' });
export const siteSelection = (site: Site) => ({
  site: site.id,
  revision: site.product === 'local' ? (site.sourceRevision ?? '') : '',
});
export type StationOption = {
  id: string;
  stationId?: string;
  name: string;
  region: string;
  agency: string;
  code?: string;
};

export type StationSearchResult = { rows: StationOption[]; unavailable: string[] };
