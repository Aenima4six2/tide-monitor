import { monthlyLevels } from '../storage/levels.ts';
import type { SceneDay, TideCoverage } from '../../shared/snapshots.ts';
import { DAY, HOUR } from '../../shared/time.ts';
import type { Advisory, Feed, Point, Tide } from '../../shared/water.ts';
import type { Site } from '../../shared/stations.ts';
import type { StationDashboard, StationHistory } from '../../shared/snapshots.ts';
import { advisories } from '../providers/nws.ts';
import {
  coops,
  monthlyMeans,
  noaaDayCoverage,
  tides as tideEvents,
  waterLevels,
} from '../providers/noaa.ts';
import { mouthArchive } from '../providers/mesonet.ts';
import { nwsStage } from '../providers/nwps.ts';
import { series } from '../providers/readings.ts';
import { dailyGageHeight, usgsRows } from '../providers/usgs.ts';
import type { NoaaRow } from '../providers/noaa.ts';
import { cached, cacheFeed } from '../storage/cache.ts';
import { levels, saveLevels } from '../storage/levels.ts';
import { reports, waterReferences } from '../storage/reports.ts';
import { settings } from '../storage/settings.ts';
import { oldestReading, retentionRevision } from '../storage/retention.ts';
import { localKey } from '../stations/local-profile.ts';
import { refreshCoastalSite } from '../stations/coops-catalog.ts';
import { matchReports, reportReadingStart } from '../forecasting/property.ts';

const minute = 60_000;
const utc = (t: string) => Date.parse(t.replace(' ', 'T') + 'Z');
const inflight = new Map<string, { task: Promise<void>; retention: number }>();
const attempted = new Map<string, { t: number; retention: number }>();
async function pull<T>(
  key: string,
  ms: number,
  load: () => Promise<T>,
  save?: (data: T) => void,
  coverage?: TideCoverage,
): Promise<void> {
  const retention = retentionRevision();
  const active = inflight.get(key);
  if (active) {
    await active.task;
    if (active.retention !== retentionRevision()) return pull(key, ms, load, save, coverage);
    return;
  }
  const now = Date.now();
  const previous = attempted.get(key);
  if (
    now - (cached(key)?.t ?? 0) < ms ||
    (previous?.retention === retention && now - previous.t < Math.min(ms, 15 * minute))
  )
    return;
  attempted.set(key, { t: now, retention });
  const task = (async () => {
    try {
      const value = await load();
      if (retention !== retentionRevision()) return;
      if (Array.isArray(value) && !value.length && !key.endsWith('/alerts'))
        throw new Error('No data returned');
      save?.(value);
      cacheFeed(key, save ? null : value, coverage);
    } catch (error) {
      console.warn(
        `Station feed ${key}: ${error instanceof Error ? error.message : 'unavailable'}`,
      );
    }
  })().finally(() => inflight.delete(key));
  inflight.set(key, { task, retention });
  return task;
}

function state<T>(
  key: string,
  now: number,
  maxAge: number,
  latest: number | null,
  records: T[],
): Feed {
  const fetchedAt = cached(key)?.t ?? null;
  const ended = latest === null ? 0 : now - latest;
  return {
    state:
      !fetchedAt || (!records.length && !key.endsWith('/alerts'))
        ? 'unavailable'
        : Math.max(now - fetchedAt, ended) > maxAge
          ? 'stale'
          : 'current',
    latest,
    fetchedAt,
  };
}
export const levelKey = (site: Site) => site.id + '/' + site.datum;
export const measurements = (site: Site, start = 0) =>
  levels(site.product === 'local' ? localKey('mouth') : levelKey(site), start);

function noaaDatum(site: Site) {
  return site.datum === 'NAVD88' ? 'NAVD' : site.datum;
}
async function stationObservations(site: Site, start: number, end: number) {
  if (site.product === 'local') return { points: await mouthArchive(start, end) };
  if (site.product === 'nws') {
    const stage = await nwsStage(site.stationId);
    if (stage?.datum !== site.datum) throw new Error('Gauge units or datum unavailable');
    return { points: stage.points.filter(point => point.t >= start && point.t <= end) };
  }
  if (site.product === 'usgs') {
    const rows = await usgsRows('continuous', {
      monitoring_location_id: 'USGS-' + site.stationId,
      parameter_code: '00065',
      ...(site.timeSeriesId ? { time_series_id: site.timeSeriesId } : {}),
      datetime: `${new Date(start).toISOString()}/${new Date(end).toISOString()}`,
    });
    return {
      points: series(
        rows.filter(row => row.unit_of_measure === 'ft'),
        row => Date.parse(row.time),
        row => row.value,
      ),
    };
  }
  const rows = await coops<NoaaRow>(site.stationId, 'water_level', noaaDatum(site), start, end);
  return waterLevels(rows);
}

function saveObservations(
  key: string,
  { points, rejected }: { points: Point[]; rejected?: number[] },
  archived = false,
) {
  if (!points.length && !rejected?.length) throw new Error('No data returned');
  saveLevels(key, points, archived, rejected);
}

export async function sceneDay(site: Site, day: number): Promise<SceneDay> {
  site = await refreshCoastalSite(site);
  const now = Date.now();
  const end = day + DAY;
  const id = site.product === 'local' ? localKey('mouth') : levelKey(site);
  const key = 'scene/' + id + '/' + day;
  const observed = () => levels(id, day - HOUR, Math.min(end, now));
  const rows = observed();
  const hasTides = site.product === 'local' || Boolean(site.prediction);
  const tideKey = site.product === 'local' ? localKey('tides') : levelKey(site) + '/tides';
  const recentTides = cached<Tide[]>(tideKey)?.value ?? [];
  // Include turning points on both sides of the station's local calendar day.
  const tideStart = day - 2 * DAY,
    tideEnd = end + 2 * DAY;
  const covered =
    recentTides.length && recentTides[0].t <= day - DAY && recentTides.at(-1)!.t >= end + DAY;
  const tideDay = 'scene/' + tideKey + '/' + day + '/bracketing-tides';
  const astroDay = key + '/astronomical';
  const retainedDay = end > oldestReading();
  const needsObservations =
    !site.predictionOnly &&
    site.product !== 'nws' &&
    end < now &&
    retainedDay &&
    (rows.length === 0 ||
      rows[0].t > day ||
      rows.at(-1)!.t < end - HOUR ||
      rows.some((row, i) => i > 0 && row.t - rows[i - 1].t > HOUR));
  const needsTides = retainedDay && hasTides && !covered;
  const needsAstronomical =
    retainedDay &&
    site.product === 'noaa' &&
    site.prediction === 'H' &&
    (day < now - 3 * DAY || end > now + 3 * DAY);
  await Promise.all([
    needsObservations &&
      pull(
        key + '/obs',
        DAY,
        () => stationObservations(site, day - HOUR, end),
        items => saveObservations(id, items, true),
      ),
    needsTides &&
      pull(tideDay, 30 * DAY, () =>
        site.product === 'local'
          ? tideEvents(tideStart, tideEnd)
          : tideEvents(tideStart, tideEnd, site.stationId, noaaDatum(site)),
      ),
    needsAstronomical &&
      pull(astroDay, 30 * DAY, async () =>
        series(
          await coops<NoaaRow>(
            site.stationId,
            'predictions',
            noaaDatum(site),
            day - HOUR,
            end + HOUR,
            '6',
          ),
          row => utc(row.t),
          row => row.v,
        ),
      ),
  ]);
  const archivedTides = cached<Tide[]>(tideDay)?.value ?? [];
  const astronomical = cached<Point[]>(astroDay)?.value ?? [];
  return {
    site: site.id,
    day,
    observed: observed(),
    tides: (covered || !archivedTides.length ? recentTides : archivedTides).filter(
      row => row.t >= tideStart && row.t <= tideEnd,
    ),
    astronomical,
    retry:
      (needsObservations && !cached(key + '/obs')) ||
      (needsTides && !archivedTides.length) ||
      (needsAstronomical && !astronomical.length),
  };
}

export async function stationDashboard(site: Site, owner: string): Promise<StationDashboard> {
  site = await refreshCoastalSite(site);
  const now = Date.now();
  const key = levelKey(site);
  const start = now - 3 * DAY;
  const end = now + 3 * DAY;
  const datum = noaaDatum(site);
  const fromCoops = (product: string, future: number, interval?: string) =>
    coops<NoaaRow>(site.stationId, product, datum, start, future, interval);
  await Promise.all([
    !site.predictionOnly &&
      pull(
        key + '/obs',
        10 * minute,
        () => stationObservations(site, site.product === 'nws' ? now - 31 * DAY : start, now),
        data => saveObservations(key, data),
      ),
    site.product === 'noaa' &&
      site.prediction &&
      pull(
        key + '/tides',
        cached(key + '/tidesCoverage') ? 6 * HOUR : 15 * minute,
        () => tideEvents(start, now + 7 * DAY, site.stationId, datum),
        undefined,
        noaaDayCoverage(start, now + 7 * DAY),
      ),
    site.product === 'noaa' &&
      site.prediction === 'H' &&
      pull(key + '/astronomical', 6 * HOUR, async () =>
        series(
          await fromCoops('predictions', end, '6'),
          row => utc(row.t),
          row => row.v,
        ),
      ),
    site.product === 'noaa' &&
      !site.predictionOnly &&
      pull(key + '/modeled', 2 * HOUR, async () =>
        series(
          await fromCoops('ofs_water_level', end),
          row => utc(row.t),
          row => row.v,
        ),
      ),
    pull(key + '/alerts', 10 * minute, () =>
      advisories(`${site.latitude.toFixed(4)},${site.longitude.toFixed(4)}`),
    ),
  ]);
  const observed = levels(key, start, now);
  const astronomical = cached<Point[]>(key + '/astronomical')?.value ?? [];
  const modeled = cached<Point[]>(key + '/modeled')?.value ?? [];
  const tides = cached<Tide[]>(key + '/tides')?.value ?? [];
  const alerts = (cached<Advisory[]>(key + '/alerts')?.value ?? []).filter(row => row.ends > now);
  return {
    site,
    now,
    observed,
    tides,
    tideCoverage: cached<TideCoverage>(key + '/tidesCoverage')?.value,
    astronomical,
    modeled,
    settings: settings(owner, site.id),
    alerts,
    feeds: {
      observed: state(
        key + '/obs',
        now,
        site.product === 'usgs' ? 2 * HOUR : HOUR,
        observed.at(-1)?.t ?? null,
        observed,
      ),
      tides: state(key + '/tides', now, 2 * DAY, tides.at(-1)?.t ?? null, tides),
      astronomical: state(
        key + '/astronomical',
        now,
        2 * DAY,
        astronomical.at(-1)?.t ?? null,
        astronomical,
      ),
      modeled: state(key + '/modeled', now, 8 * HOUR, modeled.at(-1)?.t ?? null, modeled),
      alerts: state(key + '/alerts', now, 30 * minute, null, alerts),
    },
  };
}

export async function stationHistory(
  site: Site,
  owner: string,
  webhook?: string,
): Promise<StationHistory> {
  const key = levelKey(site) + '/monthly';
  if (site.product !== 'nws' && !site.predictionOnly)
    await pull(key, DAY, async () => {
      if (site.product === 'noaa') return monthlyMeans(site.stationId, noaaDatum(site));
      const data = await dailyGageHeight(site.stationId, site.timeSeriesId);
      const months = new Map<string, { sum: number; days: number }>();
      for (const { day, value } of data) {
        const month = day.slice(0, 7);
        const current = months.get(month) ?? { sum: 0, days: 0 };
        current.sum += value;
        current.days++;
        months.set(month, current);
      }
      return [...months]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, row]) => ({
          month,
          v: row.sum / row.days,
          high: null,
          days: row.days,
        }));
    });
  let monthly = cached<StationHistory['monthly']>(key)?.value ?? [];
  if (site.product === 'nws') {
    monthly = monthlyLevels(levelKey(site));
  }
  const log = reports(owner, site.id);
  return {
    history: {
      monthly: [],
      upstream: [],
      mouth: [],
      crests: [],
      references: waterReferences(owner, site.id),
      reports: matchReports(
        log,
        log.length ? measurements(site, reportReadingStart(log) - DAY) : [],
      ),
      discordConfigured: Boolean(webhook),
    },
    monthly,
  };
}
