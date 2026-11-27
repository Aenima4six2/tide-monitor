import { DAY, HOUR } from '../../shared/time.ts';
import type { Dashboard, StationDashboard } from '../../shared/snapshots.ts';
import type { LocalSite } from '../../shared/stations.ts';
import { referenceResidual } from '../monitoring/local.ts';
import type { Account } from '../accounts.ts';
import { forecastDeparture, nearest } from '../forecasting/model.ts';
import { storedWebhook } from '../storage/settings.ts';
import {
  clearNotification,
  lastNotification,
  recordNotification,
} from '../storage/notifications.ts';

export function webhookUrl(webhook: unknown) {
  if (typeof webhook !== 'string' || webhook.length > 512) return null;
  try {
    const url = new URL(webhook.trim());
    if (
      url.origin !== 'https://discord.com' ||
      url.username ||
      url.password ||
      !/^\/api\/webhooks\/\d+\/[\w-]+$/.test(url.pathname)
    )
      return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

export function activeWebhook(account: Account) {
  const saved = storedWebhook(account.id);
  return webhookUrl(saved === undefined ? account.webhook : saved);
}

const time = (t: number) => `<t:${Math.floor(t / 1000)}:f>`;
const feet = (value: number) => value.toFixed(2) + ' ft';
type Message = { key: string; state: string; content: string };

async function baselineAlert(
  url: URL,
  account: Account,
  site: string,
  name: string,
  datum: string,
  now: number,
  limit: number,
  peak: ReturnType<typeof forecastDeparture>,
) {
  if (!peak) return;
  const key = 'elevated-forecast';
  // The clear band keeps small forecast revisions from starting a second episode.
  if (peak.excess < limit * 0.75) {
    await deliver(url, account, site, now, [], [key]);
  } else if (peak.excess >= limit) {
    await deliver(
      url,
      account,
      site,
      now,
      [
        {
          key,
          state: 'high',
          content: `**${name} · elevated forecast** at ${time(peak.point.t)}. Forecast ${feet(peak.point.v)} ${datum}, about ${feet(peak.excess)} above the usual tide of ${feet(peak.expected)} ${datum} for that time.`,
        },
      ],
      [],
    );
  }
}

export async function sendAlerts(
  data: Dashboard,
  account: Account,
  site: Pick<LocalSite, 'id' | 'name'>,
) {
  const url = activeWebhook(account);
  if (!url) return;
  if (data.settings.alertMode !== 'custom') {
    if (data.feeds.mouth.state !== 'current') return;
    return baselineAlert(
      url,
      account,
      site.id,
      site.name,
      'MHHW',
      data.now,
      data.settings.anomaly,
      forecastDeparture(data.forecast, data.localTide, data.now),
    );
  }
  const prefs = data.settings.notifications;
  const messages: Message[] = [];
  const level = data.feeds.mouth.state === 'current' ? data.levels.mouth.at(-1) : undefined;
  const threshold = data.settings.threshold;
  const forecast = level ? data.forecast.filter(row => row.t >= data.now) : [];
  const crest = forecast.reduce<(typeof data.forecast)[number] | null>(
    (highest, row) => (!highest || row.v > highest.v ? row : highest),
    null,
  );
  const bandCrest = forecast.reduce<(typeof data.forecast)[number] | null>(
    (highest, row) => (!highest || row.high > highest.high ? row : highest),
    null,
  );
  const candidate = threshold !== null && crest && crest.v >= threshold ? crest : bandCrest;
  const residual = referenceResidual(data);

  if (
    prefs.threshold &&
    threshold !== null &&
    level &&
    level.v >= threshold - data.settings.margin
  ) {
    messages.push({
      key: 'property-gauge',
      state: level.v >= threshold ? 'above' : 'near',
      content: `**${site.name}** measured ${feet(level.v)} MHHW at ${time(level.t)}. Your configured gauge threshold is ${feet(threshold)} MHHW.`,
    });
  }
  if (
    prefs.forecast &&
    threshold !== null &&
    candidate &&
    candidate.high >= threshold - data.settings.margin
  ) {
    messages.push({
      key: 'property-forecast',
      state: candidate.v >= threshold ? 'above' : candidate.high >= threshold ? 'possible' : 'near',
      content: `**Creek entrance estimate** of ${feet(candidate.v)} MHHW at ${time(candidate.t)} (historical error band ${feet(candidate.low)} to ${feet(candidate.high)}). Gauge threshold: ${feet(threshold)} MHHW.`,
    });
  }
  if (
    prefs.abnormal &&
    level &&
    data.percentile &&
    data.percentile.rank >= 95 &&
    level.v >= data.percentile.peak
  ) {
    messages.push({
      key: 'observed-high',
      state: 'high',
      content: `**Elevated creek entrance stage**: ${feet(level.v)} MHHW at ${time(level.t)}. The observed level reached the seasonal high-water range.`,
    });
  }
  if (prefs.anomaly && residual !== null && Math.abs(residual) >= data.settings.anomaly) {
    messages.push({
      key: 'reference-residual',
      state: residual > 0 ? 'high' : 'low',
      content: `**Reference gauge anomaly**: observed NAVD88 water level is ${feet(Math.abs(residual))} ${residual > 0 ? 'above' : 'below'} the NOAA astronomical tide at the reference gauge.`,
    });
  }
  if (prefs.advisory && data.feeds.alerts.state === 'current')
    for (const alert of data.alerts) {
      messages.push({
        key: 'nws-' + alert.id,
        state: 'active',
        content: `**${alert.event}** — ${alert.sender ?? 'NWS'}. ${alert.headline} \n${alert.url}`,
      });
    }
  if (prefs.astronomical && data.feeds.tides.state === 'current')
    for (const tide of data.tides) {
      if (!tide.extreme || tide.t <= data.now || tide.t > data.now + DAY) continue;
      messages.push({
        key: 'tide-' + tide.t,
        state: 'active',
        content: `**Unusually high astronomical tide** at ${site.name}: ${feet(tide.v)} MLLW at ${time(tide.t)}. In the top 1% of the 2025 predictions.`,
      });
    }
  const recurring = [
    'property-gauge',
    'property-forecast',
    'observed-high',
    'reference-residual',
  ].filter(key =>
    key === 'reference-residual' ? residual !== null : key === 'property-forecast' ? crest : level,
  );
  await deliver(url, account, site.id, data.now, messages, recurring);
}

export async function sendStationAlerts(data: StationDashboard, account: Account) {
  const url = activeWebhook(account);
  if (!url) return;
  const { site, now, feeds, settings } = data;
  if (settings.alertMode !== 'custom') {
    if (
      site.product !== 'noaa' ||
      feeds.modeled.state !== 'current' ||
      feeds.astronomical?.state !== 'current'
    )
      return;
    return baselineAlert(
      url,
      account,
      site.id,
      site.name,
      site.datum,
      now,
      settings.anomaly,
      forecastDeparture(data.modeled, data.astronomical, now),
    );
  }
  const { threshold, margin, anomaly, notifications } = settings;
  const messages: Message[] = [];
  const latest = feeds.observed.state === 'current' ? data.observed.at(-1) : null;
  const crest =
    feeds.modeled.state === 'current'
      ? data.modeled
          .filter(row => row.t > now)
          .reduce<(typeof data.modeled)[number] | null>(
            (highest, row) => (!highest || row.v > highest.v ? row : highest),
            null,
          )
      : null;
  if (notifications.threshold && latest && threshold !== null && latest.v >= threshold - margin) {
    messages.push({
      key: 'level',
      state: latest.v >= threshold ? 'above' : 'near',
      content: `**${site.name}** measured ${feet(latest.v)} ${site.datum} at ${time(latest.t)}. Your gauge threshold is ${feet(threshold)} ${site.datum}.`,
    });
  }
  if (notifications.forecast && crest && threshold !== null && crest.v >= threshold - margin) {
    messages.push({
      key: 'guidance',
      state: crest.v >= threshold ? 'above' : 'near',
      content: `**${site.name}** NOAA model guidance peaks near ${feet(crest.v)} ${site.datum} at ${time(crest.t)} in the available forecast.`,
    });
  }
  const tide =
    latest &&
    feeds.astronomical?.state === 'current' &&
    nearest(data.astronomical, latest.t, 60_000);
  if (notifications.anomaly && latest && tide && Math.abs(latest.v - tide.v) >= anomaly) {
    messages.push({
      key: 'anomaly',
      state: latest.v > tide.v ? 'high' : 'low',
      content: `**${site.name}** measured level is ${feet(Math.abs(latest.v - tide.v))} ${latest.v > tide.v ? 'above' : 'below'} the same-station astronomical prediction.`,
    });
  }
  if (notifications.advisory && feeds.alerts.state === 'current')
    for (const alert of data.alerts) {
      messages.push({
        key: 'nws-' + alert.id,
        state: 'active',
        content: `**${alert.event}** · ${site.name}\n${alert.headline}\n${alert.url}`,
      });
    }
  await deliver(url, account, site.id, now, messages, [
    ...(latest ? ['level'] : []),
    ...(tide ? ['anomaly'] : []),
    ...(crest ? ['guidance'] : []),
  ]);
}

async function deliver(
  url: URL,
  account: Account,
  site: string,
  now: number,
  messages: Message[],
  recurring: string[],
) {
  const scoped = (key: string) => `${account.id}/${site}/${key}`;
  for (const key of recurring) {
    if (!messages.some(message => message.key === key)) {
      clearNotification(scoped(key));
    }
  }
  for (const message of messages) {
    const key = scoped(message.key);
    const previous = lastNotification(key);
    const repeat = recurring.includes(message.key) && previous && now - previous.sent >= 12 * HOUR;
    if (previous?.state === message.state && !repeat) continue;
    if (previous && now - previous.sent < HOUR && message.state !== 'above') continue;
    try {
      const destination = new URL(url);
      destination.searchParams.set('wait', 'true');
      const response = await fetch(destination, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: message.content.slice(0, 1900),
          allowed_mentions: { parse: [] },
        }),
        signal: AbortSignal.timeout(8000),
        redirect: 'error',
      });
      if (!response.ok) {
        console.warn(`Discord delivery returned HTTP ${response.status}`);
        break;
      }
      recordNotification(key, message.state, now);
    } catch {
      console.warn('Discord delivery unavailable');
      break;
    }
  }
}
