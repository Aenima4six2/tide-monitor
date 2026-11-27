import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import {
  Chart as CanvasChart,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
  Filler,
} from 'chart.js';
import type { ChartDataset } from 'chart.js';
import { LogMarkers, positionLogs } from './LogMarkers.tsx';
import type { ChartLog, MarkerGroup } from './LogMarkers.tsx';
import type { ArchiveReading } from '../../../shared/snapshots.ts';
import type { Point, Tide } from '../../../shared/water.ts';
import { HOUR, ZONE } from '../../../shared/time.ts';
import { feet } from '../../formatting/measurements.ts';
import { chartSamples, isolatedRadius } from '../../calculations/chartSamples.ts';
import { remaining, stamp } from '../../formatting/time.ts';

CanvasChart.register(LineController, LineElement, LinearScale, PointElement, Tooltip, Filler);

export type Trace = {
  label: string;
  points: ArchiveReading[];
  color: string;
  gap?: number;
  dash?: boolean;
  dots?: boolean | number;
  band?: 'lower' | 'upper';
  measured?: boolean;
  reference?: boolean;
  astronomical?: boolean;
};

type ChartCursor = { now: number; datum: string; tides?: Tide[] };
type Sample = { x: number; y: number | null };
type Readout = { trace: Trace; point: Point | null };
type Overlay = { now: number; time: number; readouts: Readout[] };
const minute = 60_000;
const months = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  year: '2-digit',
});
const days = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const years = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric' });

function pointAt(trace: Trace, time: number, latest = false): Point | null {
  const { points, measured, gap = 30 * minute } = trace;
  let left = 0;
  let right = points.length;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (points[mid].t < time) left = mid + 1;
    else right = mid;
  }
  const before = points[left - 1];
  const after = points[left];
  if (after?.t === time) return after;
  if (measured) {
    if (latest) return before ?? null;
    return before && time - before.t <= gap / 3 ? before : null;
  }
  if (!before || !after || after.t - before.t > gap) return null;
  return {
    t: time,
    v: before.v + (after.v - before.v) * ((time - before.t) / (after.t - before.t)),
  };
}

function tidePhase(t: number, tides: Tide[] | undefined, traces: Trace[]) {
  const near = tides?.find(row => Math.abs(row.t - t) <= 5 * minute);
  if (near) return `Near predicted ${near.type === 'H' ? 'high' : 'low'} tide`;
  const next = tides?.find(row => row.t > t);
  if (next && next.t - t <= 8 * HOUR) {
    return `${next.type === 'H' ? 'Rising toward high' : 'Falling toward low'} tide · ${remaining(next.t, t)} to go`;
  }
  const curve = traces.find(trace => trace.astronomical);
  const before = curve && pointAt(curve, t - 15 * minute);
  const after = curve && pointAt(curve, t + 15 * minute);
  if (!before || !after) return '';
  const change = after.v - before.v;
  return Math.abs(change) < 0.015
    ? 'Predicted tide is nearly level'
    : change > 0
      ? 'Predicted tide is rising'
      : 'Predicted tide is falling';
}

function drawGuides(
  chart: Pick<CanvasChart, 'ctx' | 'chartArea' | 'scales'>,
  overlay: Overlay | null,
) {
  if (!overlay) return;
  const { ctx, chartArea: area, scales } = chart;
  const { now, time, readouts } = overlay;
  const nowX = scales.x.getPixelForValue(now);
  const cursorX = scales.x.getPixelForValue(time);
  ctx.save();
  function line(x: number, color: string, dash: number[]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x, area.top);
    ctx.lineTo(x, area.bottom);
    ctx.stroke();
  }
  line(nowX, '#78e5c7', []);
  if (Math.abs(cursorX - nowX) > 2) line(cursorX, '#dde9f1', [5, 4]);
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.rect(area.left, area.top, area.width, area.height);
  ctx.clip();
  for (const { trace, point } of readouts) {
    if (!point) continue;
    const x = scales.x.getPixelForValue(point.t);
    const y = scales.y.getPixelForValue(point.v);
    ctx.fillStyle = trace.color;
    ctx.strokeStyle = '#10222c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 4.25, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
  ctx.save();
  const tagX = Math.max(area.left, Math.min(nowX - 20, area.right - 40));
  ctx.fillStyle = '#78e5c7';
  ctx.beginPath();
  ctx.roundRect(tagX, area.top - 7, 40, 19, 5);
  ctx.fill();
  ctx.fillStyle = '#102b2a';
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NOW', tagX + 20, area.top + 3);
  ctx.restore();
}

const noLogs: ChartLog[] = [];

export function WaterChart({
  traces,
  start,
  end,
  long = false,
  summaryPeriod = 'month',
  label,
  zone = ZONE,
  cursor,
  logs = noLogs,
}: {
  traces: Trace[];
  start: number;
  end: number;
  long?: boolean;
  summaryPeriod?: 'day' | 'month' | 'year';
  label: string;
  zone?: string;
  cursor?: ChartCursor;
  logs?: ChartLog[];
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<CanvasChart<'line', Sample[]> | null>(null);
  const overlay = useRef<Overlay | null>(null);
  const help = useId();
  const pinned = useRef(false);
  const [selected, setSelected] = useState<number | null>(null);
  const visibleLogs = useMemo(
    () => logs.filter(log => log.plotTime >= start && log.plotTime <= end),
    [logs, start, end],
  );
  const timeOnly = visibleLogs.some(log => log.height === null);
  const [layout, setLayout] = useState<{ groups: MarkerGroup[]; width: number; height: number }>({
    groups: [],
    width: 0,
    height: 0,
  });
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = activeId
    ? layout.groups.find(group => group.logs[0].report.id === activeId)
    : undefined;
  const snapshot = active?.logs[0];
  const interactive = cursor !== undefined;
  const now = cursor?.now ?? end;
  const time =
    snapshot?.report.t ??
    (selected !== null && selected >= start && selected <= end ? selected : now);
  const delta = time - now;
  const isNow = delta === 0;
  const relative = isNow
    ? 'Now'
    : delta < 0
      ? `${remaining(now, time)} ago`
      : `In ${remaining(time, now)}`;
  const readouts = interactive
    ? traces
        .filter(trace => !trace.band && !trace.reference)
        .map(trace => {
          if (trace.measured && snapshot) return { trace, point: snapshot.observed };
          const point = trace.measured && delta > 0 ? null : pointAt(trace, time, isNow);
          return { trace, point };
        })
    : [];
  const phase = interactive ? tidePhase(time, cursor.tides, traces) : '';
  useEffect(() => {
    if (!ref.current) return;
    const axis = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
    });
    const period = summaryPeriod === 'day' ? days : summaryPeriod === 'year' ? years : months;
    const data = traces.map((trace): ChartDataset<'line', Sample[]> => {
      const data = chartSamples(trace.points, start, end, trace.gap);
      return {
        label: trace.label,
        data,
        borderColor: trace.color,
        backgroundColor: trace.band ? 'rgba(131,187,255,0.16)' : trace.color,
        pointRadius:
          typeof trace.dots === 'number'
            ? trace.dots
            : trace.dots
              ? 4
              : trace.measured
                ? ({ dataIndex }) => isolatedRadius(data, dataIndex)
                : 0,
        pointHoverRadius: 4,
        pointHitRadius: 12,
        borderWidth: trace.band ? 0 : trace.measured ? 2.7 : 1.9,
        borderDash: trace.dash ? [6, 5] : [],
        showLine: trace.gap !== 0,
        spanGaps: false,
        fill: trace.band === 'upper' ? '-1' : false,
      };
    });
    const heights = visibleLogs.flatMap(log => (log.height === null ? [] : [log.height]));
    const chart = new CanvasChart<'line', Sample[]>(ref.current, {
      type: 'line',
      data: { datasets: data },
      plugins: [
        {
          id: 'water-overlays',
          afterDraw: graph => drawGuides(graph, overlay.current),
          afterLayout: graph =>
            setLayout({
              groups: positionLogs(graph, visibleLogs),
              width: graph.width,
              height: graph.height,
            }),
        },
      ],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        parsing: false,
        events: interactive ? [] : undefined,
        layout: { padding: { top: timeOnly ? 37 : interactive ? 9 : 0 } },
        interaction: { intersect: false, mode: 'nearest', axis: 'x' },
        scales: {
          x: {
            type: 'linear',
            min: start,
            max: end,
            grid: { display: false },
            ticks: {
              color: '#95aebd',
              maxTicksLimit: 6,
              maxRotation: 0,
              stepSize: long ? undefined : end - start > 50 * HOUR ? 12 * HOUR : 6 * HOUR,
              callback: value => (long ? period.format(Number(value)) : axis.format(Number(value))),
            },
          },
          y: {
            suggestedMin: heights.length ? heights.reduce((a, b) => Math.min(a, b)) : undefined,
            suggestedMax: heights.length ? heights.reduce((a, b) => Math.max(a, b)) : undefined,
            grid: { color: '#283e49' },
            border: { display: false },
            ticks: {
              color: '#95aebd',
              maxTicksLimit: 6,
              callback: value => Number(value).toFixed(1),
            },
          },
        },
        plugins: {
          tooltip: {
            enabled: !interactive,
            backgroundColor: '#081721',
            filter: ctx => ctx.dataset.label !== 'Upper band' && ctx.dataset.label !== 'Lower band',
            callbacks: {
              title: items =>
                items.length
                  ? long && !traces[items[0].datasetIndex]?.measured
                    ? period.format(items[0].parsed.x ?? start)
                    : stamp(items[0].parsed.x ?? start, zone)
                  : '',
              label: item => `${item.dataset.label} · ${feet(item.parsed.y)} ft`,
            },
          },
        },
      },
    });
    chartRef.current = chart;
    return () => {
      chartRef.current = null;
      chart.destroy();
    };
  }, [traces, start, end, long, summaryPeriod, zone, interactive, visibleLogs, timeOnly]);
  useEffect(() => {
    overlay.current = interactive ? { now, time, readouts } : null;
    if (interactive) chartRef.current?.draw();
  });

  function scrub(event: PointerEvent<HTMLDivElement>) {
    const chart = chartRef.current;
    const bounds = ref.current?.getBoundingClientRect();
    if (!chart || !bounds || !bounds.width) return;
    const x = ((event.clientX - bounds.left) * chart.width) / bounds.width;
    const instant = chart.scales.x.getValueForPixel(x);
    if (instant !== undefined)
      setSelected(Math.max(start, Math.min(end, Math.round(instant / minute) * minute)));
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = {
      ArrowLeft: -30 * minute,
      ArrowDown: -30 * minute,
      ArrowRight: 30 * minute,
      ArrowUp: 30 * minute,
      PageDown: -6 * HOUR,
      PageUp: 6 * HOUR,
    };
    if (event.key === 'Escape') {
      pinned.current = false;
      setSelected(null);
    } else if (event.key === 'Home') setSelected(start);
    else if (event.key === 'End') setSelected(end);
    else if (event.key in steps)
      setSelected(Math.max(start, Math.min(end, time + steps[event.key])));
    else return;
    if (event.key !== 'Escape') pinned.current = true;
    event.preventDefault();
  }
  return (
    <>
      {cursor && (
        <div className="chart-readout" role="group" aria-label="Chart readout">
          <div className="chart-readout-head">
            <p>
              <strong>{relative}</strong>{' '}
              <time dateTime={new Date(time).toISOString()}>{stamp(time, zone)}</time>
            </p>
            <button
              type="button"
              onClick={() => {
                pinned.current = false;
                setSelected(null);
              }}
              className="chart-now-btn"
            >
              Jump to now
            </button>
          </div>
          <div className="chart-values">
            {readouts.map(({ trace, point }) => (
              <div key={trace.label} className="chart-value" style={{ borderColor: trace.color }}>
                <span>{trace.label}</span>
                <b>{point ? `${feet(point.v)} ft` : '—'}</b>
                {trace.measured && (
                  <small title={point ? stamp(point.t, zone) : undefined}>
                    {point ? stamp(point.t, zone).split(', ').at(-1) : 'No reading'}
                  </small>
                )}
              </div>
            ))}
          </div>
          {cursor.tides?.length || traces.some(trace => trace.astronomical) ? (
            <p className="chart-phase">{phase || 'Astronomical tide phase unavailable'}</p>
          ) : null}
        </div>
      )}
      <div className="plot">
        <canvas ref={ref} role="img" aria-label={label} />
        {cursor && (
          <div
            className="chart-scrubber"
            role="slider"
            tabIndex={0}
            aria-label="Inspect water levels by time"
            aria-valuemin={start}
            aria-valuemax={end}
            aria-valuenow={time}
            aria-describedby={help}
            aria-valuetext={[
              relative,
              stamp(time, zone),
              phase,
              ...readouts.map(
                ({ trace, point }) =>
                  `${trace.label} ${point ? `${feet(point.v)} feet ${cursor.datum}` : 'unavailable'}`,
              ),
            ]
              .filter(Boolean)
              .join('. ')}
            onKeyDown={key}
            onPointerMove={event => {
              if (event.buttons || (event.pointerType === 'mouse' && !pinned.current)) scrub(event);
            }}
            onPointerDown={event => {
              pinned.current = true;
              if (event.pointerType !== 'mouse')
                event.currentTarget.setPointerCapture(event.pointerId);
              scrub(event);
            }}
            onPointerLeave={event => {
              if (event.pointerType === 'mouse' && !pinned.current) setSelected(null);
            }}
          />
        )}
        <LogMarkers {...layout} active={active} select={setActiveId} zone={zone} />
      </div>
      {visibleLogs.length > 0 && (
        <p className="chart-log-key caption">
          <i /> Water Log · hover, focus, or tap a point
          {timeOnly && '. Hollow points above the plot have no gauge reading.'}
        </p>
      )}
      {cursor && (
        <p className="chart-help caption" id={help}>
          Hover or use the arrow keys to inspect the timeline. Click or tap to select a time.
        </p>
      )}
    </>
  );
}
