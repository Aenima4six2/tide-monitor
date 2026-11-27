import { useEffect, useState } from 'react';
import { get } from '../../api/client.ts';
import { RecentHistoryChart } from './RecentHistoryChart.tsx';
import { chartLogs } from './LogMarkers.tsx';
import { WaterChart } from './WaterChart.tsx';
import type { Trace } from './WaterChart.tsx';
import { DAY } from '../../../shared/time.ts';
import type { Site, LocalGauge } from '../../../shared/stations.ts';
import type { ObservedYear, StationHistory } from '../../../shared/snapshots.ts';

const year = 365.2425 * 24;
const ranges = [
  [24, '24h'],
  [48, '48h'],
  [72, '72h'],
  [30 * 24, '1mo'],
  [90 * 24, '3mo'],
  [year, '1y'],
  [5 * year, '5y'],
  [Infinity, 'All'],
] as const;
export function ChartRange({ value, change }: { value: number; change: (n: number) => void }) {
  return (
    <div className="segmented chart-ranges" aria-label="Chart range">
      {ranges.map(([n, label]) => (
        <button
          key={label}
          type="button"
          className={value === n ? 'selected' : ''}
          aria-pressed={value === n}
          onClick={() => change(n)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const monthLabel = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
export function ArchiveChart({
  archive,
  site,
  station,
  name,
  datum,
  zone,
  hours,
  now,
}: {
  archive: StationHistory | null;
  site: Site;
  station: LocalGauge | Site;
  name: string;
  datum: string;
  zone?: string;
  hours: number;
  now: number;
}) {
  const yearly = hours === year;
  const params = new URLSearchParams({
    site: site.id,
    gauge: 'role' in station ? station.role : 'station',
    revision: site.product === 'local' ? (site.sourceRevision ?? '') : '',
  });
  const path = yearly ? '/api/year-observations?' + params : '';
  const [observations, setObservations] = useState<{
    path: string;
    value: ObservedYear | null;
  } | null>(null);
  useEffect(() => {
    if (!path || !archive) return;
    const controller = new AbortController();
    get<ObservedYear>(path, { signal: controller.signal })
      .then(value => {
        if (!controller.signal.aborted) setObservations({ path, value });
      })
      .catch(() => {
        if (!controller.signal.aborted) setObservations({ path, value: null });
      });
    return () => controller.abort();
  }, [path, now, archive]);
  const loaded = yearly && observations?.path === path;
  const observed = loaded ? observations.value : null;
  if (!archive) return <p className="empty">Loading station history…</p>;
  const hist = archive.history;
  if (hours === 30 * 24 || hours === 90 * 24)
    return (
      <RecentHistoryChart
        months={hours === 30 * 24 ? 1 : 3}
        now={now}
        days={archive.recent?.['role' in station ? station.role : 'station']}
        station={station}
        reports={hist.reports}
        zone={'role' in station ? zone : station.timezone}
      />
    );
  let rows: StationHistory['monthly'] = archive.monthly;
  if ('role' in station && station.role === 'reference') rows = hist.monthly;
  if ('role' in station && station.role === 'upstream')
    rows = hist.upstream.map(row => ({ ...row, high: null }));
  if ('role' in station && station.role === 'mouth') {
    const groups = new Map<string, { total: number; days: number; high: number }>();
    for (const day of hist.mouth) {
      const month = day.day.slice(0, 7);
      const row = groups.get(month) ?? { total: 0, days: 0, high: -Infinity };
      row.days++;
      row.total += day.mean;
      row.high = Math.max(row.high, day.peak);
      groups.set(month, row);
    }
    rows = [...groups].map(([month, r]) => ({
      month,
      v: r.total / r.days,
      high: r.high,
      days: r.days,
    }));
  }
  const end = observed?.end ?? now;
  const cutoff = observed?.start ?? now - hours * 3_600_000;
  const points = rows
    .map(row => ({ ...row, t: Date.parse(row.month + '-01T00:00:00Z') }))
    .filter(row => row.t >= cutoff && row.t <= end)
    .sort((a, b) => a.t - b.t);
  const logs = chartLogs(hist.reports, station, yearly ? 'reading' : 'entry').filter(
    log => log.plotTime >= cutoff && log.plotTime <= end,
  );
  const measured = observed?.points ?? [];
  const coverageDate = new Intl.DateTimeFormat('en-US', {
    timeZone: 'role' in station ? zone : station.timezone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  let observationStatus = '';
  if (yearly) {
    if (!loaded) observationStatus = 'Loading gauge observations…';
    else if (!observed) observationStatus = 'Gauge observations could not be loaded.';
    else if (!measured.length) observationStatus = 'No retained gauge readings in this period.';
  }
  if (!points.length && !logs.length && !measured.length)
    return (
      <p className="empty">
        {observationStatus || 'No archived months for this station in the selected range.'}
      </p>
    );
  const first = points[0]?.t;
  const last = points.at(-1)?.t;
  const start = Number.isFinite(cutoff)
    ? cutoff
    : Math.min(first ?? now, logs.at(-1)?.plotTime ?? now) - DAY;
  const traces: Trace[] = [];
  if (measured.length)
    traces.push({
      label: 'Observed gauge level',
      points: measured,
      color: '#70e5c6',
      dots: 0.8,
      measured: true,
    });
  if (points.length)
    traces.push({
      label: 'Monthly mean',
      points,
      gap: 32 * DAY,
      color: measured.length ? '#80bcff' : '#70e5c6',
      dots: true,
    });
  const highs = points.flatMap(row => (row.high == null ? [] : [{ t: row.t, v: row.high }]));
  if (highs.length)
    traces.push({
      label: 'Highest recorded level',
      points: highs,
      gap: 32 * DAY,
      color: '#b0adf8',
      dash: true,
      dots: true,
    });
  return (
    <div className="archive-chart">
      <p className="caption">
        {measured.length > 0
          ? `Retained gauge readings from ${coverageDate.format(measured[0].t)} through ${coverageDate.format(measured[measured.length - 1].t)}`
          : first !== undefined && last !== undefined
            ? `${monthLabel.format(first)} – ${monthLabel.format(last)} · ${points.length} months with data`
            : observationStatus || 'No archived months for this station in the selected range.'}
      </p>
      <WaterChart
        long
        label={
          name +
          (measured.length
            ? ' observed and archived water levels in feet '
            : ' monthly water levels in feet ') +
          datum
        }
        traces={traces}
        logs={logs}
        zone={'role' in station ? zone : station.timezone}
        start={start}
        end={end}
      />
      {traces.length > 0 && (
        <>
          <div className="legend">
            {traces.map(line => (
              <span key={line.label}>
                <i
                  style={{
                    borderColor: line.color,
                    borderTopStyle: line.dash ? 'dashed' : 'solid',
                  }}
                />{' '}
                {line.label}
              </span>
            ))}
          </div>
          <p className="caption">
            {measured.length > 0
              ? 'Water Log markers with a reading use the gauge measurement time. Gaps show breaks in observations. '
              : observationStatus + ' '}
            {points.length > 0 && <>Monthly summaries in ft {datum} can include partial months.</>}
          </p>
        </>
      )}
    </div>
  );
}
