import { DAY, HOUR } from '../../shared/time.ts';
import type { Advisory, Feed, Point, Tide, Weather } from '../../shared/water.ts';
import type { Dashboard, History, TideCoverage } from '../../shared/snapshots.ts';
import type { Station } from '../../shared/stations.ts';
import { mouthArchive as fetchMouthArchive } from '../providers/mesonet.ts';
import { crests as fetchCrests, mouthObserved as fetchMouthObserved } from '../providers/nwps.ts';
import {
  referenceMonthly as fetchReferenceMonthly,
  reference as fetchReference,
  referenceObservations as fetchReferenceObservations,
  tides as fetchTides,
  noaaDayCoverage,
} from '../providers/noaa.ts';
import {
  upstreamDaily as fetchUpstreamDaily,
  upstreamObserved as fetchUpstreamObserved,
  creekFlow as fetchCreekFlow,
} from '../providers/usgs.ts';
import { weather as fetchWeather, advisories as fetchAdvisories } from '../providers/nws.ts';
import {
  dailyPeaks,
  forecast,
  nearest,
  quantile,
  seasonalRank,
  thresholdWindow,
  validate,
} from '../forecasting/model.ts';
import { cache as putCache, cached as getCache, cacheFeed } from '../storage/cache.ts';
import { levels as readLevels, saveLevels as writeLevels } from '../storage/levels.ts';
import { reports, waterReferences } from '../storage/reports.ts';
import { settings } from '../storage/settings.ts';
import {
  matchReports,
  propertyRecovery,
  propertyRisk,
  reportReadingStart,
} from '../forecasting/property.ts';
import { oldestReading, retentionRevision } from '../storage/retention.ts';
import { localKey, localSources } from '../stations/local-profile.ts';
import { publish } from '../events.ts';

const cache = (key: string, value: unknown) => putCache(localKey(key), value);
const cached = <T>(key: string) => getCache<T>(localKey(key));
const levels = (key: string, start?: number, end?: number) => readLevels(localKey(key), start, end);
const saveLevels = (key: string, values: Point[], archived = false) =>
  writeLevels(localKey(key), values, archived);

const MIN = 60_000;
function newState() {
  return {
    checks: new Map<string, number>(),
    refreshing: null as Promise<Dashboard> | null,
    historic: [] as ReturnType<typeof dailyPeaks>,
    model: null as ReturnType<typeof validate>,
    modelUpdated: 0,
    retention: retentionRevision(),
    historyRefresh: 0,
  };
}
const states = new WeakMap<ReturnType<typeof localSources>, ReturnType<typeof newState>>();
function state() {
  const profile = localSources();
  let value = states.get(profile);
  if (!value) {
    value = newState();
    states.set(profile, value);
  }
  if (value.retention !== retentionRevision()) {
    value = newState();
    states.set(profile, value);
  }
  return value;
}

async function update<T>(
  key: string,
  cadence: number,
  load: () => Promise<T>,
  process?: (value: T) => void,
  coverage?: TideCoverage,
) {
  const { checks, retention } = state();
  const now = Date.now();
  if (
    now - (checks.get(key) ?? 0) < Math.min(cadence, 10 * MIN) ||
    now - (cached(key)?.t ?? 0) < cadence
  )
    return;
  checks.set(key, now);
  try {
    const result = await load();
    if (retention !== retentionRevision()) return;
    if (Array.isArray(result) && !result.length && key !== 'alerts')
      throw new Error('No readings returned');
    if (result === null) throw new Error('No readings returned');
    process?.(result);
    cacheFeed(localKey(key), process ? null : result, coverage);
  } catch (error) {
    console.warn(
      `${key} refresh failed: ${error instanceof Error ? error.message : 'unknown error'}`,
    );
  }
}

function feed(key: string, latest: number | undefined | null, maxAge: number, now: number): Feed {
  const fetchedAt = cached(key)?.t ?? null;
  return {
    fetchedAt,
    latest: latest ?? null,
    state:
      !fetchedAt || latest === undefined
        ? 'unavailable'
        : now - (latest ?? fetchedAt) > maxAge || now - fetchedAt > maxAge
          ? 'stale'
          : 'current',
  };
}

async function backfillMouth(now: number) {
  const retention = retentionRevision();
  const start = Date.UTC(2012, 0, 1); // First day of the IEM HML archive.
  let cursor = Math.max(oldestReading(), cached<number>('mouth-archive')?.value ?? start);
  const cutoff = Math.floor(now / DAY) * DAY - DAY;
  while (cursor < cutoff) {
    const end = Math.min(cursor + 365 * DAY, cutoff);
    const chunk = await fetchMouthArchive(cursor, end).catch(() => fetchMouthArchive(cursor, end));
    if (retention !== retentionRevision()) return;
    if (chunk.length) {
      saveLevels('mouth', chunk, true);
      state().modelUpdated = 0;
    }
    cursor = end;
    cache('mouth-archive', cursor);
  }
}

async function historyJob(now: number, owner: string) {
  const monitor = state();
  if (now - monitor.historyRefresh < HOUR) return;
  monitor.historyRefresh = now;
  await Promise.all([
    update('crests', 12 * HOUR, fetchCrests),
    update('monthly', DAY, fetchReferenceMonthly),
    update('upstreamDaily', DAY, fetchUpstreamDaily),
    backfillMouth(now).catch(error => console.warn('Creek archive refresh failed:', error.message)),
  ]);
  publish(owner, 'all');
}

function curves(now: number, points: Point[]) {
  const monitor = state();
  if (now - monitor.modelUpdated > HOUR) {
    const all = levels('mouth', 0, now);
    monitor.model = validate(all);
    monitor.historic = dailyPeaks(all, localSources().site.timezone);
    monitor.modelUpdated = now;
  }
  const { model } = monitor;
  const baseline = model?.baseline;
  const origin = points.at(-1);
  const localTide: Point[] = [];
  let residual: Dashboard['residual'] = null;
  if (baseline) {
    for (
      let t = Math.floor((now - 3 * DAY) / (15 * MIN)) * 15 * MIN;
      t <= now + DAY;
      t += 15 * MIN
    ) {
      localTide.push({ t, v: baseline(t) });
    }
    if (origin && now - origin.t <= HOUR) {
      const v = origin.v - baseline(origin.t);
      let hours = 0;
      if (v >= 0.5) {
        let previous = origin.t;
        for (let i = points.length - 2; i >= 0; i--) {
          const point = points[i];
          if (previous - point.t > 18 * MIN || point.v - baseline(point.t) < 0.5) break;
          previous = point.t;
        }
        hours = (origin.t - previous) / HOUR;
      }
      residual = { point: { t: origin.t, v }, hours };
    }
  }
  return { localTide, residual, forecast: model && origin ? forecast(model, origin, now) : [] };
}

function dashboard(now: number): Dashboard {
  const readings: Record<Station, Point[]> = {
    mouth: levels('mouth', now - 3 * DAY, now),
    upstream: levels('upstream', now - 3 * DAY, now),
    reference: levels('reference', now - 3 * DAY, now),
  };
  const localTides = cached<Tide[]>('tides')?.value ?? [];
  const refHighs =
    cached<Tide[]>('astronomicalBaseline')
      ?.value.filter(row => row.type === 'H')
      .map(row => row.v) ?? [];
  const extreme = refHighs.length >= 500 ? quantile(refHighs, 0.99) : Infinity;
  const referenceTide = cached<Point[]>('referenceTide')?.value ?? [];
  const referenceModel = cached<Point[]>('referenceModel')?.value ?? [];
  const weather = cached<Weather>('weather')?.value ?? null;
  const flow = cached<Point>('flow')?.value ?? null;
  const alerts = (cached<Advisory[]>('alerts')?.value ?? []).filter(row => row.ends > now);
  const est = curves(now, readings.mouth);
  return {
    now,
    levels: readings,
    settings: settings('primary', localSources().site.id),
    tideCoverage: cached<TideCoverage>('tidesCoverage')?.value,
    tides: localTides.map(row => ({
      ...row,
      extreme: row.type === 'H' && row.v >= extreme,
    })),
    referenceTide: referenceTide.filter(row => row.t >= now - 3 * DAY && row.t <= now + 3 * DAY),
    referenceModel: referenceModel.filter(row => row.t >= now - 3 * DAY && row.t <= now + 3 * DAY),
    ...est,
    window: null,
    property: null,
    recovery: null,
    skill: state().model?.skill ?? [],
    percentile: seasonalRank(state().historic, now, localSources().site.timezone),
    weather,
    flow,
    alerts,
    feeds: {
      mouth: feed('mouth', readings.mouth.at(-1)?.t, HOUR, now),
      upstream: feed('upstream', readings.upstream.at(-1)?.t, 2 * HOUR, now),
      reference: feed('reference', readings.reference.at(-1)?.t, HOUR, now),
      tides: feed('tides', localTides.at(-1)?.t, 2 * DAY, now),
      referenceTide: feed('referenceTide', referenceTide.at(-1)?.t, 2 * DAY, now),
      referenceModel: feed('referenceModel', referenceModel.at(-1)?.t, 8 * HOUR, now),
      weather: feed('weather', weather?.t, 2 * HOUR, now),
      alerts: feed('alerts', null, 30 * MIN, now),
      flow: feed('flow', flow?.t, 3 * DAY, now),
    },
  };
}

export function personalized(data: Dashboard, owner: string): Dashboard {
  const config = settings(owner, localSources().site.id);
  const window = thresholdWindow(data.forecast, config.threshold, data.now);
  const log = reports(owner, localSources().site.id).filter(row => row.degree !== 'unspecified');
  const hasRecovery = window?.end && log.filter(row => row.peak && row.dry).length >= 18;
  const water =
    log.length >= 34 || hasRecovery ? levels('mouth', reportReadingStart(log) - DAY, data.now) : [];
  const property = water.length
    ? propertyRisk(matchReports(log, water), water, data.forecast, window, data.now)
    : null;
  const recovery = hasRecovery
    ? propertyRecovery(log, water, config.threshold, window, data.now)
    : null;
  return { ...data, settings: config, window, property, recovery };
}

export function refresh(owner: string) {
  const monitor = state();
  if (monitor.refreshing) return monitor.refreshing;
  const now = Date.now();
  void historyJob(now, owner);
  const start = now - 3 * DAY;
  const end = now + 3 * DAY;
  monitor.refreshing = Promise.all([
    update('mouth', 10 * MIN, fetchMouthObserved, values => saveLevels('mouth', values)),
    update(
      'upstream',
      15 * MIN,
      () => fetchUpstreamObserved(start, now),
      values => saveLevels('upstream', values),
    ),
    update(
      'reference',
      10 * MIN,
      () => fetchReferenceObservations(start, now),
      ({ points, rejected }) => {
        if (!points.length && !rejected.length) throw new Error('No readings returned');
        writeLevels(localKey('reference'), points, false, rejected);
      },
    ),
    update(
      'tides',
      cached('tidesCoverage') ? 6 * HOUR : 10 * MIN,
      () => fetchTides(start, now + 10 * DAY),
      undefined,
      noaaDayCoverage(start, now + 10 * DAY),
    ),
    update('astronomicalBaseline', 30 * DAY, () =>
      fetchTides(Date.UTC(2025, 0, 1), Date.UTC(2025, 11, 31)),
    ),
    update('referenceTide', 6 * HOUR, () => fetchReference('predictions', start, end)),
    update('referenceModel', HOUR, () => fetchReference('ofs_water_level', start, end)),
    update('weather', 20 * MIN, () => fetchWeather(now)),
    update('alerts', 5 * MIN, fetchAdvisories),
    update('flow', HOUR, fetchCreekFlow),
  ])
    .then(() => dashboard(Date.now()))
    .finally(() => {
      monitor.refreshing = null;
    });
  return monitor.refreshing;
}

export function history(owner = 'primary', webhook = process.env.DISCORD_WEBHOOK_URL): History {
  const cutoff = oldestReading();
  const log = reports(owner, localSources().site.id);
  const archive = cached<{ day: string; value: number }[]>('upstreamDaily')?.value ?? [];
  const months = new Map<string, { total: number; days: number }>();
  for (const row of archive) {
    const month = row.day.slice(0, 7);
    const value = months.get(month) ?? { total: 0, days: 0 };
    value.total += row.value;
    value.days++;
    months.set(month, value);
  }
  return {
    monthly: cached<History['monthly']>('monthly')?.value ?? [],
    upstream: [...months].map(([month, row]) => ({
      month,
      v: row.total / row.days,
      days: row.days,
    })),
    mouth: cutoff
      ? state().historic.filter(row => row.day >= new Date(cutoff).toISOString().slice(0, 10))
      : state().historic,
    crests: cached<Point[]>('crests')?.value ?? [],
    reports: matchReports(log, log.length ? levels('mouth', reportReadingStart(log) - DAY) : []),
    references: waterReferences(owner, localSources().site.id),
    discordConfigured: Boolean(webhook),
  };
}

export function referenceResidual(data: Dashboard) {
  const last =
    data.feeds.reference.state === 'current' &&
    data.feeds.referenceTide.state === 'current' &&
    data.levels.reference.at(-1);
  const predicted = last && nearest(data.referenceTide, last.t, 60_000);
  return last && predicted ? last.v - predicted.v : null;
}
