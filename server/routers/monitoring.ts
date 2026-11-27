import { recentStatements } from '../providers/nws.ts';
import { siteSelection } from '../../shared/stations.ts';
import type { DashboardResponse, HistoryResponse } from '../../shared/snapshots.ts';
import express, { type Response } from 'express';
import { history, personalized, refresh } from '../monitoring/local.ts';
import { activeWebhook } from '../alerts/discord.ts';
import { visibleAdvisories, dismissAdvisory, advisoryVersion } from '../storage/advisories.ts';
import { cache, cached } from '../storage/cache.ts';
import { localKey } from '../stations/local-profile.ts';
import { historyCutoff } from '../../shared/retention.ts';
import { DAY, localDate } from '../../shared/time.ts';
import { dailyLevels, observedArchive } from '../storage/levels.ts';
import { publish } from '../events.ts';
import type { Advisory, WeatherStatement } from '../../shared/water.ts';
import { matchesSelected } from '../middleware/selectedSite.ts';
import { levelKey, sceneDay, stationDashboard, stationHistory } from '../monitoring/station.ts';
import { accountOf } from '../middleware/account.ts';
import { siteOf } from '../middleware/selectedSite.ts';

export const monitoringRouter = express.Router();
monitoringRouter.get('/weather-statements', async (req, res) => {
  const site = siteOf(res);
  const selected = siteSelection(site);
  if (req.query.site !== selected.site || req.query.revision !== selected.revision) {
    res.sendStatus(409);
    return;
  }
  const point = site.latitude.toFixed(4) + ',' + site.longitude.toFixed(4);
  const key = 'weather-statements/' + point;
  const last = cached<WeatherStatement[]>(key);
  const now = Date.now();
  const start = now - 2 * DAY;
  if (last && now - last.t < 10 * 60_000) {
    res.json(last.value.filter(row => row.sent >= start));
    return;
  }
  try {
    const statements = await recentStatements(point, start, now);
    cache(key, statements);
    res.json(statements);
  } catch {
    res.status(503).json({ error: 'Recent NWS statements are temporarily unavailable.' });
  }
});

monitoringRouter.get('/scene-day', async (req, res) => {
  const site = siteOf(res);
  if (
    site.id !== req.query.site ||
    (site.product === 'local' && (req.query.revision ?? '') !== (site.sourceRevision ?? ''))
  ) {
    res.sendStatus(409);
    return;
  }
  const date = String(req.query.date ?? '');
  const day = Date.parse(date + 'T00:00:00Z');
  if (
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !Number.isFinite(day) ||
    new Date(day).toISOString().slice(0, 10) !== date
  ) {
    res.status(400).json({ error: 'Choose a valid calendar day.' });
    return;
  }
  res.json(await sceneDay(site, day));
});
monitoringRouter.get('/dashboard', async (_req, res: Response<DashboardResponse>) => {
  const site = siteOf(res);
  const owner = accountOf(res).id;
  if (site.product === 'local') {
    const local = personalized(await refresh(owner), owner);
    res.json({
      site,
      local: { ...local, alerts: visibleAdvisories(local.alerts, owner, site.id) },
    });
  } else {
    const station = await stationDashboard(site, owner);
    res.json({
      site: station.site,
      station: { ...station, alerts: visibleAdvisories(station.alerts, owner, site.id) },
    });
  }
});
monitoringRouter.get('/year-observations', (req, res) => {
  const site = siteOf(res);
  if (
    req.query.site !== site.id ||
    (site.product === 'local' && (req.query.revision ?? '') !== (site.sourceRevision ?? ''))
  ) {
    res.sendStatus(409);
    return;
  }
  const gauge = req.query.gauge;
  let key: string, gapMinutes: number;
  if (
    site.product === 'local' &&
    (gauge === 'mouth' || gauge === 'upstream' || gauge === 'reference')
  ) {
    key = localKey(gauge);
    gapMinutes = site.gauges[gauge].cadence * 3;
  } else if (site.product !== 'local' && gauge === 'station') {
    key = levelKey(site);
    gapMinutes = site.product === 'usgs' ? 60 : 18;
  } else {
    res.status(400).json({ error: 'Choose a gauge for the selected station.' });
    return;
  }
  const end = Date.now(),
    start = historyCutoff(12, end);
  res.json({
    start,
    end,
    points: observedArchive(accountOf(res).id, site.id, key, start, end, gapMinutes * 60_000),
  });
});
monitoringRouter.get('/history', async (_req, res: Response<HistoryResponse>) => {
  const account = accountOf(res);
  const { id } = account;
  const webhook = activeWebhook(account)?.href ?? '';
  const site = siteOf(res);
  const now = Date.now(),
    start = historyCutoff(3, now);
  if (site.product === 'local') {
    const firstDay = localDate(start, site.timezone),
      lastDay = localDate(now, site.timezone);
    const recent = {
      mouth: dailyLevels(localKey('mouth'), start, now, site.timezone),
      upstream: dailyLevels(localKey('upstream'), start, now, site.timezone),
      reference: dailyLevels(localKey('reference'), start, now, site.timezone),
    };
    const upstream = new Map<number, { t: number; v: number; high: number | null }>(
      recent.upstream.map(row => [row.t, row]),
    );
    for (const row of cached<{ day: string; value: number }[]>(localKey('upstreamDaily'))?.value ??
      []) {
      const t = Date.parse(row.day);
      if (row.day >= firstDay && row.day <= lastDay)
        upstream.set(t, { t, v: row.value, high: upstream.get(t)?.high ?? null });
    }
    res.json({
      site,
      history: history(id, webhook),
      monthly: [],
      recent: { ...recent, upstream: [...upstream.values()].sort((a, b) => a.t - b.t) },
    });
  } else {
    res.json({
      site,
      ...(await stationHistory(site, id, webhook)),
      recent: { station: dailyLevels(levelKey(site), start, now, site.timezone) },
    });
  }
});

monitoringRouter.post('/advisories/dismiss', (req, res) => {
  if (!matchesSelected(req, res)) return;
  const site = siteOf(res),
    owner = accountOf(res).id;
  const key = site.product === 'local' ? localKey('alerts') : levelKey(site) + '/alerts';
  const alert = cached<Advisory[]>(key)?.value.find(
    row => row.ends > Date.now() && advisoryVersion(row) === req.body?.version,
  );
  if (!alert) {
    res.status(409).json({
      error: 'This advisory has changed or expired. Reopen it to see the latest version.',
    });
    return;
  }
  dismissAdvisory(owner, site.id, alert);
  res.json({ cleared: true });
  publish(owner, 'dashboard');
});
