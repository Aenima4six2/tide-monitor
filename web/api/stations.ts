import type { Site, StationSearchResult } from '../../shared/stations.ts';
import { get, write } from './client.ts';

export const fetchSite = () => get<Site | null>('/api/site');
export const selectStation = (id: string, group = false) =>
  write<Site>('/api/site', 'PUT', { id, group });

export function searchStations(q: string, source: string, signal: AbortSignal) {
  const params = new URLSearchParams({ q, source });
  return get<StationSearchResult>('/api/stations?' + params, { signal });
}
