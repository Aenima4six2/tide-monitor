import { useState, useEffect } from 'react';
import type { Site } from '../../shared/stations.ts';
import type { SceneDay } from '../../shared/snapshots.ts';
import { DAY } from '../../shared/time.ts';
import { get } from '../api/client.ts';

export function useSceneDay(site: Site, t: number, live: boolean) {
  const [archive, setArchive] = useState<{ path: string; data: SceneDay } | null>(null);
  const [archiveError, setArchiveError] = useState('');
  const hasTides = site.product === 'local' || Boolean(site.prediction);
  const day = Math.floor(t / DAY) * DAY;
  const dayPath =
    live && !hasTides
      ? ''
      : '/api/scene-day?' +
        new URLSearchParams({
          site: site.id,
          date: new Date(day).toISOString().slice(0, 10),
          ...(site.product === 'local' && site.sourceRevision
            ? { revision: site.sourceRevision }
            : {}),
        });
  useEffect(() => {
    setArchiveError('');
    if (!dayPath) return;
    const abort = new AbortController();
    let timer = setTimeout(fetchDay, 120);
    async function fetchDay() {
      try {
        const result = await get<SceneDay>(dayPath, { signal: abort.signal });
        if (abort.signal.aborted) return;
        setArchive({ path: dayPath, data: result });
        setArchiveError('');
        if (result.retry) timer = setTimeout(fetchDay, 15 * 60_000);
      } catch {
        if (abort.signal.aborted) return;
        setArchiveError(dayPath);
        timer = setTimeout(fetchDay, 60_000);
      }
    }
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [dayPath]);
  const stationBlock = archive?.path === dayPath ? archive.data : null;
  return { stationBlock, archiveError, failed: Boolean(dayPath && dayPath === archiveError) };
}
