import { useState } from 'react';
import { chartLogs } from '../components/charts/LogMarkers.tsx';
import { RecentHistoryChart } from '../components/charts/RecentHistoryChart.tsx';
import { WaterChart } from '../components/charts/WaterChart.tsx';
import { SectionInfo } from '../components/feedback/SectionInfo.tsx';
import type { Trace } from '../components/charts/WaterChart.tsx';
import { DAY } from '../../shared/time.ts';
import type { Site } from '../../shared/stations.ts';
import type { StationHistory as Archive } from '../../shared/snapshots.ts';
import { ExportLink } from '../components/layout/ExportLink.tsx';
import { ReportSummary } from '../components/feedback/ReportSummary.tsx';
import { historyRange } from '../calculations/historyRange.ts';

export function StationHistory({ site, data }: { site: Site; data: Archive | null }) {
  const [recentMonths, setMonths] = useState(0);
  const [group, setGroup] = useState<'month' | 'year'>('month');
  const grouped = new Map<string, { count: number; sum: number; high: number }>();
  for (const row of data?.monthly ?? []) {
    const key = group === 'year' ? row.month.slice(0, 4) : row.month;
    const item = grouped.get(key) ?? { count: 0, sum: 0, high: -Infinity };
    const weight = row.days ?? 1;
    item.sum += row.v * weight;
    item.count += weight;
    item.high = row.high === null ? item.high : Math.max(item.high, row.high);
    grouped.set(key, item);
  }
  const ordered = [...grouped].sort(([a], [b]) => a.localeCompare(b));
  const mean = ordered.map(([date, row]) => ({ t: Date.parse(date), v: row.sum / row.count }));
  const highs = ordered.flatMap(([date, row]) =>
    Number.isFinite(row.high) ? [{ t: Date.parse(date), v: row.high }] : [],
  );
  const range = historyRange(mean, data?.history.reports ?? [], group);
  const traces: Trace[] = [
    {
      label: 'Mean stage',
      points: mean,
      color: '#70e5c6',
      dots: true,
      gap: (group === 'month' ? 40 : 390) * DAY,
    },
  ];
  if (highs.length)
    traces.push({
      label: 'Highest stage',
      points: highs,
      color: '#b0adf8',
      dots: true,
      dash: true,
      gap: (group === 'month' ? 40 : 390) * DAY,
    });
  return (
    <div className="history-layout">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <div className="heading-with-info">
              <h2>{site.name}</h2>
              <SectionInfo title="Water level history">
                Switch between monthly and annual summaries to compare water levels over time at
                this station. Export the series to analyze it separately.
              </SectionInfo>
            </div>
            <p>
              {site.agency} · ft {site.datum}
            </p>
          </div>
          <div className="segmented" aria-label="Water level history range">
            {[1, 3].map(value => (
              <button
                key={value}
                aria-pressed={recentMonths === value}
                className={recentMonths === value ? 'selected' : ''}
                onClick={() => setMonths(value)}
              >
                {value}mo
              </button>
            ))}
            <button
              aria-pressed={!recentMonths && group === 'month'}
              className={recentMonths === 0 && group === 'month' ? 'selected' : ''}
              onClick={() => {
                setMonths(0);
                setGroup('month');
              }}
            >
              Monthly
            </button>
            <button
              aria-pressed={!recentMonths && group === 'year'}
              className={recentMonths === 0 && group === 'year' ? 'selected' : ''}
              onClick={() => {
                setMonths(0);
                setGroup('year');
              }}
            >
              Annual
            </button>
          </div>
        </div>
        {recentMonths ? (
          <RecentHistoryChart
            months={recentMonths}
            days={data?.recent?.station}
            reports={data?.history.reports}
            station={site}
            zone={site.timezone}
          />
        ) : range ? (
          <WaterChart
            {...range}
            label={`${site.name} historical levels in feet ${site.datum}`}
            traces={traces}
            zone={site.timezone}
            logs={chartLogs(data?.history.reports, site)}
            long
            summaryPeriod={group}
          />
        ) : (
          <div className="empty">
            {data ? 'Station history is unavailable from this source.' : 'Loading station history…'}
          </div>
        )}
        <p className="caption">
          {recentMonths
            ? 'Daily summaries use station-local dates. Days with incomplete coverage can appear.'
            : site.product === 'nws'
              ? 'Monthly summaries of NWS gauge readings retained by this monitor (UTC).'
              : site.predictionOnly
                ? 'This station publishes tide predictions only.'
                : site.product === 'noaa'
                  ? 'NOAA verified monthly water levels. Months flagged as inferred are omitted.'
                  : 'USGS daily mean gage height. Gage datum is specific to this station.'}
        </p>
        <div className="export-list">
          <ExportLink file="station" site={site}>
            Observed readings
          </ExportLink>
          {mean.length > 0 && (
            <ExportLink file="station-monthly" site={site}>
              Monthly summaries
            </ExportLink>
          )}
        </div>
      </section>
      {data && (
        <div className="history-details">
          <ReportSummary reports={data.history.reports} zone={site.timezone} />
        </div>
      )}
    </div>
  );
}
