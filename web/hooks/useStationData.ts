import { useRef, useState } from 'react';
import type {
  Dashboard as Snapshot,
  StationDashboard,
  HistoryResponse,
} from '../../shared/snapshots.ts';
import type { Site } from '../../shared/stations.ts';
import { fetchDashboard, fetchHistory } from '../api/monitoring.ts';
import { fetchSite } from '../api/stations.ts';
import { useLiveUpdates } from './useLiveUpdates.ts';

function versionOf(site: Site | null) {
  return site
    ? [site.id, site.product, site.product === 'local' ? (site.sourceRevision ?? '') : ''].join('/')
    : null;
}

export function useStationData(onStationChange: () => void) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [gauge, setGauge] = useState<StationDashboard | null>(null);
  const [archive, setArchive] = useState<HistoryResponse | null>(null);
  const [site, setSite] = useState<Site | null>();
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [loading, setLoading] = useState(true);
  const revision = useRef(0);
  const activeId = useRef<string | null>(null);
  const historyRevision = useRef(0);
  async function load(includeHistory = true) {
    const version = ++revision.current;
    try {
      const active = await fetchSite();
      if (version !== revision.current) return;
      const changed = activeId.current !== versionOf(active);
      if (changed) {
        activeId.current = versionOf(active);
        setData(null);
        setGauge(null);
        setArchive(null);
        setHistoryError('');
        onStationChange();
        setLoading(true);
      }
      setSite(active);
      if (!active) {
        setError('');
        return;
      }
      const loadHistory = includeHistory || changed;
      const historyVersion = loadHistory ? ++historyRevision.current : historyRevision.current;
      const stateRequest = fetchDashboard().then(snapshot => {
        if (version !== revision.current || versionOf(snapshot.site) !== versionOf(active)) return;
        setSite(snapshot.site);
        setData(snapshot.local ?? null);
        setGauge(snapshot.station ?? null);
        setLoading(false);
      });
      const historyRequest =
        loadHistory &&
        fetchHistory().then(
          snapshot => {
            if (
              historyVersion === historyRevision.current &&
              versionOf(snapshot.site) === activeId.current
            ) {
              setArchive(snapshot);
              setHistoryError('');
            }
          },
          error => {
            if (
              historyVersion === historyRevision.current &&
              versionOf(active) === activeId.current
            )
              setHistoryError(
                error instanceof Error ? error.message : 'Could not load station history.',
              );
          },
        );
      await stateRequest;
      if (version === revision.current) setError('');
      await historyRequest;
    } catch (error) {
      if (version === revision.current)
        setError(
          error instanceof Error ? error.message : 'Could not reach the monitoring service.',
        );
    } finally {
      if (version === revision.current) setLoading(false);
    }
  }
  const live = useLiveUpdates(load);
  function selectSite(next: Site) {
    ++revision.current;
    ++historyRevision.current;
    activeId.current = versionOf(next);
    setSite(next);
    setData(null);
    setGauge(null);
    setArchive(null);
    setHistoryError('');
    setError('');
    setLoading(true);
    onStationChange();
  }
  return {
    site,
    data,
    gauge,
    archive,
    error: error || historyError,
    loading,
    live,
    load,
    selectSite,
  };
}
