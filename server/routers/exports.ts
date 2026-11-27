import express from 'express';
import { localKey } from '../stations/local-profile.ts';
import type { Station } from '../../shared/stations.ts';
import { levels } from '../storage/levels.ts';
import { waterReferences } from '../storage/reports.ts';
import { history } from '../monitoring/local.ts';
import { activeWebhook } from '../alerts/discord.ts';
import { measurements, stationHistory } from '../monitoring/station.ts';
import { accountOf } from '../middleware/account.ts';
import { siteOf } from '../middleware/selectedSite.ts';

export const exportsRouter = express.Router();
function csvCell(value: unknown) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const text = String(value);
  return '"' + (/^\s*[=+\-@]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
}
const iso = (t: number | null | undefined) => (t ? new Date(t).toISOString() : '');
exportsRouter.get('/export/:kind', async (req, res) => {
  const kind = req.params.kind;
  const account = accountOf(res);
  const owner = account.id;
  const webhook = activeWebhook(account)?.href ?? '';
  const site = siteOf(res);
  if (
    (req.query.site !== undefined && req.query.site !== site.id) ||
    (req.query.product !== undefined && req.query.product !== site.product) ||
    (req.query.revision !== undefined &&
      req.query.revision !== (site.product === 'local' ? (site.sourceRevision ?? '') : ''))
  ) {
    res.status(409).json({ error: 'The monitoring station changed. Reload before exporting.' });
    return;
  }
  function output(heading: string, rows: Iterable<unknown[]>) {
    res.attachment(`tide-monitor-${site.id}-${kind}.csv`).type('text/csv');
    res.send(
      [heading, ...Array.from(rows, row => row.map(csvCell).join(','))].join('\r\n') + '\r\n',
    );
  }
  if (kind === 'references') {
    output(
      'reference_utc,note,station,source,datum,observed_utc,observed_ft,prediction_utc,astronomical_ft',
      waterReferences(owner, site.id).flatMap(ref =>
        ref.readings.map(r => [
          iso(ref.t),
          ref.note,
          r.station,
          r.source,
          r.datum,
          iso(r.observed?.t),
          r.observed?.v,
          iso(r.predicted?.t),
          r.predicted?.v,
        ]),
      ),
    );
  } else if (kind === 'reports') {
    const log =
      site.product === 'local'
        ? history(owner, webhook)
        : (await stationHistory(site, owner, webhook)).history;
    output(
      'observed_at_utc,degree,depth_in,onset_utc,peak_utc,dry_utc,notes,photo,matched_gauge_utc,gauge_stage_ft,gauge_datum,captured_conditions_json',
      log.reports.map(row => [
        iso(row.t),
        row.degree,
        row.depth,
        iso(row.onset),
        iso(row.peak),
        iso(row.dry),
        row.notes,
        row.photo,
        iso(row.gauge?.t),
        row.gauge?.v,
        site.datum,
        row.conditions ? JSON.stringify(row.conditions) : null,
      ]),
    );
  } else if (kind === 'station') {
    output(
      'time_utc,stage_ft,datum,source',
      measurements(site).map(row => [iso(row.t), row.v, site.datum, site.agency]),
    );
  } else if (kind === 'station-monthly' && site.product !== 'local') {
    const archive = await stationHistory(site, owner, webhook);
    output(
      'month,mean_ft,highest_ft,observed_days,datum',
      archive.monthly.map(row => [row.month, row.v, row.high, row.days, site.datum]),
    );
  } else if (site.product === 'local' && Object.hasOwn(site.gauges, kind)) {
    const id = kind as Station;
    output(
      'time_utc,stage_ft,datum,source',
      levels(localKey(id)).map(row => [
        iso(row.t),
        row.v,
        site.gauges[id].datum,
        site.gauges[id].detail,
      ]),
    );
  } else if (kind === 'monthly' && site.product === 'local') {
    output(
      'month,mean_ft_navd88,high_ft_navd88',
      history().monthly.map(row => [row.month, row.v, row.high]),
    );
  } else if (kind === 'upstream-monthly' && site.product === 'local') {
    output(
      'month,mean_ft_usgs_gage_datum,days',
      history().upstream.map(row => [row.month, row.v, row.days]),
    );
  } else {
    res.sendStatus(404);
  }
});
