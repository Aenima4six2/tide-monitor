import { useState } from 'react';
import { chartLogs } from '../components/charts/LogMarkers.tsx';
import { RecentHistoryChart } from '../components/charts/RecentHistoryChart.tsx';
import { WaterChart } from '../components/charts/WaterChart.tsx';
import { SectionInfo } from '../components/feedback/SectionInfo.tsx';
import type { Trace } from '../components/charts/WaterChart.tsx';
import { feet } from '../formatting/measurements.ts';
import { stamp } from '../formatting/time.ts';
import { DAY, localDate } from '../../shared/time.ts';
import type { History as Archive } from '../../shared/snapshots.ts';
import type { LocalSite } from '../../shared/stations.ts';
import { ExportLink } from '../components/layout/ExportLink.tsx';
import { ReportSummary } from '../components/feedback/ReportSummary.tsx';
import { historyRange } from '../calculations/historyRange.ts';

export function LocalHistory({
  site,
  data,
  threshold,
  recent,
}: {
  site: LocalSite;
  data: Archive | null;
  threshold: number | null;
  recent?: import('../../shared/snapshots.ts').StationHistory['recent'];
}) {
  const [kind, setKind] = useState<'mouth' | 'reference' | 'upstream'>('mouth');
  const [recentMonths, setMonths] = useState(0);
  const [group, setGroup] = useState<'month' | 'year'>('month');
  const [seasonal, setSeasonal] = useState(false);
  const [crests, setCrests] = useState<number[]>([]);
  if (!data) return <section className="panel waiting">Loading station archives…</section>;
  const months = new Map<string, { sum: number; count: number; high: number }>();
  const rows =
    kind === 'mouth'
      ? data.mouth.map(row => ({ date: row.day, v: row.mean, high: row.peak, weight: 1 }))
      : kind === 'reference'
        ? data.monthly.map(row => ({ date: row.month, v: row.v, high: row.high, weight: 1 }))
        : data.upstream.map(row => ({ date: row.month, v: row.v, high: null, weight: row.days }));
  const climatology = new Map<string, { sum: number; weight: number; years: Set<string> }>();
  for (const row of rows) {
    const month = row.date.slice(5, 7);
    const entry = climatology.get(month) ?? { sum: 0, weight: 0, years: new Set<string>() };
    entry.sum += row.v * row.weight;
    entry.weight += row.weight;
    entry.years.add(row.date.slice(0, 4));
    climatology.set(month, entry);
  }
  const canAdjust = [...climatology.values()].filter(entry => entry.years.size >= 3).length === 12;
  const adjusted = !recentMonths && seasonal && canAdjust;
  for (const row of rows) {
    const key = row.date.slice(0, group === 'year' ? 4 : 7);
    const current = months.get(key) ?? { sum: 0, count: 0, high: -Infinity };
    const reference = climatology.get(row.date.slice(5, 7))!;
    current.sum += (row.v - (adjusted ? reference.sum / reference.weight : 0)) * row.weight;
    current.count += row.weight;
    if (!adjusted && row.high !== null) current.high = Math.max(current.high, row.high);
    months.set(key, current);
  }
  const amounts = [...months].sort(([a], [b]) => a.localeCompare(b));
  const mean = amounts.map(([date, row]) => ({ t: Date.parse(date), v: row.sum / row.count }));
  const highs = amounts.flatMap(([date, row]) =>
    Number.isFinite(row.high) ? [{ t: Date.parse(date), v: row.high }] : [],
  );
  const traces: Trace[] = [
    {
      label: 'Mean water level',
      points: mean,
      color: '#70e5c6',
      dots: true,
      gap: (group === 'year' ? 390 : 40) * DAY,
    },
  ];
  if (highs.length)
    traces.push({
      label: 'Highest water level',
      points: highs,
      color: '#b0adf8',
      dots: true,
      gap: (group === 'year' ? 390 : 40) * DAY,
      dash: true,
    });
  const datum = kind === 'mouth' ? 'MHHW' : kind === 'upstream' ? 'USGS gage datum' : 'NAVD88';
  const range = historyRange(mean, data.reports, group);
  const logs = chartLogs(data.reports, site.gauges[kind]);
  if (adjusted)
    for (const log of logs) {
      const month = localDate(log.report.t, site.timezone).slice(5, 7);
      const reference = climatology.get(month)!;
      if (log.height !== null) log.height -= reference.sum / reference.weight;
    }
  const exceedances = new Map<string, { above: number; complete: number }>();
  if (threshold !== null)
    for (const row of data.mouth) {
      const period = row.day.slice(0, group === 'year' ? 4 : 7);
      const counts = exceedances.get(period) ?? { above: 0, complete: 0 };
      counts.complete++;
      if (row.peak >= threshold) counts.above++;
      exceedances.set(period, counts);
    }
  return (
    <div className="history-layout">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <div className="heading-with-info">
              <h2>Water level history</h2>
              <SectionInfo title="Water level history">
                Compare monthly or annual levels for a selected station. Where enough data exists,
                remove the average seasonal cycle to highlight longer-term changes.
              </SectionInfo>
            </div>
            <p>
              {adjusted
                ? 'Feet above or below the long-run mean for the calendar month'
                : `Feet above ${datum}`}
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
              className={recentMonths === 0 && group === 'month' ? 'selected' : ''}
              onClick={() => {
                setMonths(0);
                setGroup('month');
              }}
              aria-pressed={!recentMonths && group === 'month'}
            >
              Monthly
            </button>
            <button
              className={recentMonths === 0 && group === 'year' ? 'selected' : ''}
              onClick={() => {
                setMonths(0);
                setGroup('year');
              }}
              aria-pressed={!recentMonths && group === 'year'}
            >
              Annual
            </button>
          </div>
        </div>
        <div className="station-tabs">
          {(
            [
              ['mouth', 'Creek entrance'],
              ['upstream', 'Upstream gauge'],
              ['reference', 'Reference gauge'],
            ] as const
          ).map(([id, name]) => (
            <button
              key={id}
              className={id === kind ? 'selected' : ''}
              aria-pressed={id === kind}
              onClick={() => setKind(id)}
            >
              {name}
            </button>
          ))}
        </div>
        {!recentMonths && canAdjust && (
          <label className="check-field">
            <input
              type="checkbox"
              checked={seasonal}
              onChange={event => setSeasonal(event.target.checked)}
            />{' '}
            Remove the average seasonal cycle
          </label>
        )}
        {recentMonths ? (
          <RecentHistoryChart
            months={recentMonths}
            days={recent?.[kind]}
            reports={data.reports}
            station={site.gauges[kind]}
            zone={site.timezone}
          />
        ) : range ? (
          <WaterChart
            {...range}
            label={
              adjusted
                ? 'Seasonally adjusted water levels in feet'
                : `${group} water levels in feet above ${datum}`
            }
            traces={traces}
            logs={logs}
            zone={site.timezone}
            long
            summaryPeriod={group}
          />
        ) : (
          <p className="empty">This archive is being loaded.</p>
        )}
        <p className="caption">
          {recentMonths
            ? 'Daily summaries use station-local dates. Days with incomplete coverage can appear.'
            : kind === 'mouth'
              ? 'NWS observations and the Iowa Environmental Mesonet HML archive. Daily summaries require at least 216 six-minute readings.'
              : kind === 'upstream'
                ? 'USGS daily means aggregated by calendar month or year.'
                : 'NOAA verified monthly means and monthly highs. Months flagged as inferred are omitted.'}{' '}
          Partial periods can appear.
        </p>
        <div className="export-list">
          <ExportLink file={kind} site={site}>
            Observed readings
          </ExportLink>
          {kind === 'reference' && (
            <ExportLink file="monthly" site={site}>
              Monthly summaries
            </ExportLink>
          )}
          {kind === 'upstream' && (
            <ExportLink file="upstream-monthly" site={site}>
              Monthly summaries
            </ExportLink>
          )}
        </div>
      </section>
      <div className="history-details">
        <ReportSummary zone={site.timezone} reports={data.reports} />
        {threshold !== null && (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>Days at or above your threshold</h2>
                <p>Creek entrance gauge · {feet(threshold)} ft MHHW</p>
              </div>
            </div>
            {[...exceedances]
              .reverse()
              .slice(0, 18)
              .map(([period, row]) => (
                <div className="data-row" key={period}>
                  <b>{period}</b>
                  <span>
                    {row.above} of {row.complete} observed days
                  </span>
                </div>
              ))}
            {!exceedances.size && <p>Archived daily measurements are still loading.</p>}
          </section>
        )}
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Compare creek entrance crests</h2>
              <p>NWS historic crests · ft MHHW</p>
            </div>
          </div>
          {data.crests.length ? (
            <>
              <div className="tide-list">
                {[...data.crests]
                  .sort((a, b) => b.v - a.v)
                  .slice(0, 12)
                  .map(row => (
                    <label className="data-row" key={row.t}>
                      <span>
                        <input
                          type="checkbox"
                          checked={crests.includes(row.t)}
                          onChange={() =>
                            setCrests(current =>
                              current.includes(row.t)
                                ? current.filter(t => t !== row.t)
                                : [...current.slice(-1), row.t],
                            )
                          }
                        />{' '}
                        {stamp(row.t, site.timezone)} ·{' '}
                        {localDate(row.t, site.timezone).slice(0, 4)}
                      </span>
                      <strong>{feet(row.v)} ft</strong>
                    </label>
                  ))}
              </div>
              {crests.length === 2 && (
                <p className="conditions">
                  The two selected crests differ by{' '}
                  <strong>
                    {feet(
                      Math.abs(
                        (data.crests.find(row => row.t === crests[0])?.v ?? 0) -
                          (data.crests.find(row => row.t === crests[1])?.v ?? 0),
                      ),
                    )}{' '}
                    ft MHHW
                  </strong>
                  .
                </p>
              )}
            </>
          ) : (
            <p>Historic crests are unavailable.</p>
          )}
        </section>
      </div>
    </div>
  );
}
