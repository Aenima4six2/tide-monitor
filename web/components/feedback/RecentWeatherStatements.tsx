import { useEffect, useState } from 'react';
import { siteSelection, type Site } from '../../../shared/stations.ts';
import type { WeatherStatement } from '../../../shared/water.ts';
import { get } from '../../api/client.ts';
import { stamp } from '../../formatting/time.ts';

export function RecentWeatherStatements({ site, now }: { site: Site; now: number }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ path: string; rows: WeatherStatement[] | null } | null>(
    null,
  );
  const path = '/api/weather-statements?' + new URLSearchParams(siteSelection(site));
  const refresh = Math.floor(now / 600_000);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    get<WeatherStatement[]>(path, { signal: controller.signal })
      .then(rows => {
        if (!controller.signal.aborted) setResult({ path, rows });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ path, rows: null });
      });
    return () => controller.abort();
  }, [open, path, refresh]);
  return (
    <details className="weather-statements" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>Recent NWS weather statements</summary>
      {open &&
        (result?.path !== path ? (
          <p role="status">Loading statements…</p>
        ) : result.rows === null ? (
          <p role="status">Recent NWS statements are temporarily unavailable.</p>
        ) : result.rows.length === 0 ? (
          <p>
            No matching flood or severe weather notices found for this area in the past 48 hours.
          </p>
        ) : (
          <>
            <p>
              Selected flood and severe weather notices issued for the gauge area in the past 48
              hours.
            </p>
            {result.rows.map(row => (
              <details key={row.url}>
                <summary>
                  {row.event} · {row.type === 'Cancel' ? 'Cancellation' : row.type} ·{' '}
                  {stamp(row.sent, site.timezone)}
                </summary>
                <p>
                  <strong>{row.headline}</strong>
                </p>
                <p>{row.area}</p>
                <p className="advisory-text">{row.description}</p>
                <a href={row.url} target="_blank" rel="noreferrer">
                  Source statement from NWS
                </a>
              </details>
            ))}
          </>
        ))}
    </details>
  );
}
