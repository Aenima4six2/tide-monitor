import { localSources } from '../stations/local-profile.ts';
import { DAY, HOUR } from '../../shared/time.ts';
import type { Advisory, Weather, WeatherStatement } from '../../shared/water.ts';
import { metarArchive } from './mesonet.ts';
import { json } from './readings.ts';

const nws = 'https://api.weather.gov';
function localPoint() {
  const { latitude, longitude } = localSources().site;
  return latitude.toFixed(4) + ',' + longitude.toFixed(4);
}
type Quantity = { value: number | null; unitCode: string };
type Observation = {
  timestamp: string;
  windSpeed: Quantity;
  windGust: Quantity;
  windDirection: Quantity;
  seaLevelPressure: Quantity;
  barometricPressure: Quantity;
};
type Interval = { validTime: string; value: number | null };
async function rainForecast(now: number) {
  const pointData = await json<{ properties: { forecastGridData: string } }>(
    nws + '/points/' + localPoint(),
  );
  const gridUrl = new URL(pointData.properties.forecastGridData);
  if (gridUrl.origin !== nws) throw new Error('Unexpected NWS grid URL');
  const grid = await json<{
    properties: { quantitativePrecipitation: { uom: string; values: Interval[] } };
  }>(gridUrl.href);
  if (grid.properties.quantitativePrecipitation.uom !== 'wmoUnit:mm') return null;
  const end = now + 48 * HOUR;
  const sorted = grid.properties.quantitativePrecipitation.values
    .flatMap(row => {
      const [start, duration] = row.validTime.split('/');
      const parts = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(duration);
      const t = Date.parse(start);
      const interval = parts
        ? (Number(parts[1] ?? 0) * 24 + Number(parts[2] ?? 0) + Number(parts[3] ?? 0) / 60) * HOUR
        : 0;
      return row.value === null || !Number.isFinite(t) || !interval
        ? []
        : [{ t, interval, value: row.value }];
    })
    .sort((a, b) => a.t - b.t);
  let total = 0;
  let coveredThrough = now;
  for (const item of sorted) {
    const overlap = Math.min(item.t + item.interval, end) - Math.max(item.t, coveredThrough);
    if (overlap <= 0) continue;
    if (item.t > coveredThrough) return null;
    total += (item.value * overlap) / item.interval;
    coveredThrough += overlap;
  }
  return coveredThrough >= end ? total / 25.4 : null;
}

export async function weather(now: number): Promise<Weather> {
  const [result, history, rain] = await Promise.allSettled([
    json<{ features: { properties: Observation }[] }>(
      nws + '/stations/' + localSources().weather + '/observations?limit=48',
    ),
    metarArchive(now - 2 * DAY, now + DAY),
    rainForecast(now),
  ]);
  if (result.status === 'rejected') throw result.reason;
  const observations = result.value.features
    .map(feature => feature.properties)
    .filter(row => Date.parse(row.timestamp) <= now + 5 * 60_000)
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  if (!observations.length) throw new Error('No weather observations');
  const latest = observations[0];
  const t = Date.parse(latest.timestamp);
  const wind = (q: Quantity) =>
    q?.unitCode === 'wmoUnit:km_h-1' && q.value !== null ? q.value / 1.609344 : null;
  const pressure = (q: Quantity) =>
    q?.unitCode === 'wmoUnit:Pa' && q.value !== null ? q.value / 100 : null;
  const prior = observations.find(row => t - Date.parse(row.timestamp) >= 6 * HOUR);
  const pressureNow = pressure(latest.barometricPressure);
  const pressureThen = prior ? pressure(prior.barometricPressure) : null;
  let onshoreHours = 0;
  let previous = t;
  let known = false;
  for (const row of observations) {
    const time = Date.parse(row.timestamp);
    const speed = wind(row.windSpeed);
    const direction = row.windDirection?.value;
    if (speed == null || direction == null || previous - time > 90 * 60_000) break;
    known = true;
    if (speed < 10 || direction < 22.5 || direction > 112.5) break;
    onshoreHours = (t - time) / HOUR;
    previous = time;
  }
  const rainRows =
    history.status === 'fulfilled'
      ? history.value.filter(row => row.t > t - DAY && row.t <= t)
      : [];
  const rainHours = new Map(rainRows.map(row => [Math.floor(row.t / HOUR), row.rain]));
  const amounts = [...rainHours.values()];
  return {
    t,
    windMph: wind(latest.windSpeed),
    gustMph: wind(latest.windGust),
    direction: latest.windDirection?.value ?? null,
    onshoreHours: known ? onshoreHours : null,
    pressure: pressureNow,
    pressureChange:
      pressureNow === null ||
      pressureThen === null ||
      !prior ||
      t - Date.parse(prior.timestamp) > 8 * HOUR
        ? null
        : pressureNow - pressureThen,
    rain24:
      amounts.length === 24 && amounts.every(amount => amount !== null)
        ? amounts.reduce<number>((sum, value) => sum + (value ?? 0), 0)
        : null,
    rainAhead: rain.status === 'fulfilled' ? rain.value : null,
  };
}

export async function advisories(coords = localPoint()): Promise<Advisory[]> {
  const response = await json<{
    features: {
      id: string;
      properties: {
        id: string;
        event: string;
        headline: string;
        description: string;
        ends: string | null;
        expires: string;
        status: string;
        senderName?: string;
        areaDesc?: string;
        instruction?: string;
      };
    }[];
  }>(nws + '/alerts/active?point=' + coords);
  return response.features
    .filter(
      row =>
        row.properties.status === 'Actual' &&
        /flood|surge|hurricane|tropical storm/i.test(row.properties.event),
    )
    .map(({ id, properties: a }) => ({
      id: a.id,
      event: a.event,
      headline: a.headline,
      description: a.description,
      ends: Date.parse(a.ends ?? a.expires),
      url: id,
      sender: a.senderName,
      area: a.areaDesc,
      instruction: a.instruction ?? undefined,
    }));
}

// Issued statements include cancellations, which disappear from the active-alert feed.
export async function recentStatements(point: string, start: number, end: number) {
  const params = new URLSearchParams({
    point,
    status: 'actual',
    start: new Date(start).toISOString().slice(0, 19) + 'Z',
    end: new Date(end).toISOString().slice(0, 19) + 'Z',
    limit: '100',
  });
  type Page = {
    pagination?: { next?: string };
    features: {
      id: string;
      properties: {
        status: string;
        event: string;
        sent: string;
        headline: string;
        description: string;
        areaDesc: string;
        messageType: string;
      };
    }[];
  };
  const statements = new Map<string, WeatherStatement>();
  const cursors = new Set<string>();
  for (;;) {
    const page = await json<Page>(nws + '/alerts?' + params);
    for (const { id, properties: p } of page.features) {
      const sent = Date.parse(p.sent);
      if (
        p.status !== 'Actual' ||
        !/flood|surge|storm|hurricane|typhoon|gale|high surf|special marine|blizzard|wind/i.test(
          p.event,
        ) ||
        !Number.isFinite(sent) ||
        sent < start ||
        sent > end ||
        !id.startsWith(nws + '/alerts/')
      )
        continue;
      statements.set(id, {
        url: id,
        sent,
        event: p.event,
        headline: p.headline,
        description: p.description,
        area: p.areaDesc,
        type: p.messageType,
      });
    }
    // NWS orders by issuance, newest first. Keep the point and original window on later pages.
    if (statements.size >= 5 || !page.features.length || !page.pagination?.next) break;
    const cursor = new URL(page.pagination.next).searchParams.get('cursor');
    if (!cursor || cursors.has(cursor)) throw new Error('NWS statement pagination unavailable');
    cursors.add(cursor);
    params.set('cursor', cursor);
  }
  return [...statements.values()].sort((a, b) => b.sent - a.sent).slice(0, 5);
}
