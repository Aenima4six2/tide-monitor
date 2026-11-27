import { useEffect, useId, useMemo, useRef } from 'react';
import type { Chart } from 'chart.js';
import { feet, signed } from '../../formatting/measurements.ts';
import { stamp } from '../../formatting/time.ts';
import { degrees } from '../../../shared/reports.ts';
import type { Point } from '../../../shared/water.ts';
import type { Report } from '../../../shared/reports.ts';
import type { Site, LocalGauge } from '../../../shared/stations.ts';

export type ChartLog = {
  report: Report;
  plotTime: number;
  observed: Point | null;
  predicted: Point | null;
  matched: boolean;
  datum: string;
  height: number | null;
};

export function chartLogs(
  reports: Report[] | undefined,
  station: LocalGauge | Site,
  time: 'entry' | 'reading' = 'entry',
): ChartLog[] {
  const local = 'role' in station;
  const source = local ? station.detail : station.agency + ' · ' + station.stationId;
  const stationId = source.split(' · ').at(-1);
  const datum = station.datum;
  return (reports ?? []).map(report => {
    const reading = report.conditions?.readings.find(
      r => r.datum === datum && (r.source === source || r.source.split(' · ').at(-1) === stationId),
    );
    // Older reports have a matched primary gauge, sometimes matched to a separately logged flood peak.
    const matched =
      !report.conditions &&
      (!local || station.role === 'mouth') &&
      !!report.gauge &&
      Math.abs(report.gauge.t - report.t) <= 9 * 60_000;
    const observed = reading?.observed ?? (matched ? report.gauge : null);
    return {
      report,
      plotTime: time === 'reading' && observed ? observed.t : report.t,
      observed,
      predicted: reading?.predicted ?? null,
      matched,
      datum,
      height: observed?.v ?? null,
    };
  });
}

export type MarkerGroup = { x: number; y: number; logs: ChartLog[] };

// Combine markers that would cover one another, keeping every entry in the preview.
export function positionLogs(chart: Pick<Chart, 'scales' | 'chartArea'>, logs: ChartLog[]) {
  const groups: MarkerGroup[] = [];
  const columns = new Map<number, MarkerGroup[]>();
  for (const log of logs) {
    const x = chart.scales.x.getPixelForValue(log.plotTime);
    const y =
      log.height === null ? chart.chartArea.top - 24 : chart.scales.y.getPixelForValue(log.height);
    const column = Math.floor(x / 14);
    let match: MarkerGroup | undefined;
    for (let i = column - 1; i <= column + 1 && !match; i++) {
      match = columns.get(i)?.find(g => Math.abs(g.x - x) < 14 && Math.abs(g.y - y) < 14);
    }
    if (match) match.logs.push(log);
    else {
      const group = { x, y, logs: [log] };
      groups.push(group);
      if (!columns.has(column)) columns.set(column, []);
      columns.get(column)!.push(group);
    }
  }
  return groups;
}

export function LogMarkers({
  groups,
  width,
  height,
  active,
  select,
  zone,
}: {
  groups: MarkerGroup[];
  width: number;
  height: number;
  active?: MarkerGroup;
  select: (id: string | null) => void;
  zone: string;
}) {
  const tipId = useId();
  const entryDate = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      }),
    [zone],
  );
  const opened = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    const dismiss = (e: PointerEvent) => {
      if (!opened.current?.contains(e.target as Node)) select(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (opened.current?.contains(document.activeElement))
        opened.current.querySelector('button')?.focus();
      select(null);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [active, select]);

  const cardWidth = Math.min(288, width);
  return groups.map(group => {
    const { x, y, logs } = group;
    const { report, height: level } = logs[0];
    const open = group === active;
    const label =
      logs.length > 1
        ? `${logs.length} Water Log entries`
        : `Water Log entry · ${entryDate.format(report.t)}`;
    const left = Math.max(0, Math.min(width - cardWidth, x - cardWidth / 2));
    return (
      <div
        key={report.id}
        ref={open ? opened : undefined}
        className={'log-anchor' + (open ? ' open' : '')}
        style={{ left: x, top: y }}
        onPointerEnter={e => {
          if (e.pointerType === 'mouse') select(report.id);
        }}
        onPointerLeave={e => {
          if (e.pointerType === 'mouse' && open) select(null);
        }}
        onBlur={e => {
          if (open && !e.currentTarget.contains(e.relatedTarget)) select(null);
        }}
      >
        <button
          type="button"
          className={'log-point' + (level === null ? ' time-only' : '')}
          aria-label={label}
          aria-describedby={open ? tipId : undefined}
          onFocus={() => select(report.id)}
          onClick={() => select(report.id)}
        >
          <span>{logs.length > 1 ? logs.length : ''}</span>
        </button>
        {open && (
          <div
            className={'log-preview ' + (y < height / 2 ? 'below' : 'above')}
            style={{ left: left - x, width: cardWidth }}
          >
            <div role="tooltip" id={tipId} className="log-card" tabIndex={0}>
              {logs.map(({ report: row, observed, predicted, matched, datum, height }) => (
                <article key={row.id}>
                  <header>
                    <strong>
                      {row.degree === 'unspecified' ? 'Water Log entry' : degrees[row.degree]}
                    </strong>
                    <time dateTime={new Date(row.t).toISOString()}>{entryDate.format(row.t)}</time>
                  </header>
                  <p className="log-level">
                    {observed
                      ? `${matched ? 'Matched' : 'Observed'} ${feet(observed.v)} ft ${datum} · ${stamp(observed.t, zone)}`
                      : 'No observed gauge reading'}
                  </p>
                  {observed && height !== null && height !== observed.v && (
                    <p className="log-level">Seasonally adjusted · {signed(height)} ft</p>
                  )}
                  {predicted && (
                    <p className="log-level">
                      Predicted tide {feet(predicted.v)} ft {datum} · {stamp(predicted.t, zone)}
                    </p>
                  )}
                  {row.depth !== null && <p>Depth at site · {row.depth} in</p>}
                  {row.photo && (
                    <img
                      src={`/api/reports/${encodeURIComponent(row.id)}/photo`}
                      alt="Water log observation"
                      loading="lazy"
                    />
                  )}
                  {row.notes && <p className="log-note">{row.notes}</p>}
                  {(row.onset || row.peak || row.dry) && (
                    <p className="log-level log-timing">
                      {[
                        row.onset && `Onset ${stamp(row.onset, zone)}`,
                        row.peak && `Peak ${stamp(row.peak, zone)}`,
                        row.dry && `Dry ${stamp(row.dry, zone)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  });
}
