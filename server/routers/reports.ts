import express from 'express';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { degrees } from '../../shared/reports.ts';
import type { Report } from '../../shared/reports.ts';
import { writeReport, saveReference, storedReportTime, reportPhoto } from '../storage/reports.ts';
import { publish } from '../events.ts';
import { accountOf } from '../middleware/account.ts';
import { siteOf, matchesSelected } from '../middleware/selectedSite.ts';
import { captureConditions } from '../monitoring/captureConditions.ts';
import { refresh } from '../monitoring/local.ts';
import { stationDashboard } from '../monitoring/station.ts';
import { selectedSite } from '../stations/catalog.ts';
import { bounded } from './validation.ts';

export const reportsRouter = express.Router();
async function prepareSnapshot(res: Response) {
  const site = siteOf(res),
    owner = accountOf(res).id;
  if (site.product === 'local') await refresh(owner);
  else await stationDashboard(site, owner);
  const current = selectedSite(owner);
  if (
    current?.id === site.id &&
    current.product === site.product &&
    (site.product !== 'local' ||
      (current.product === 'local' && current.sourceRevision === site.sourceRevision))
  )
    return true;
  res
    .status(409)
    .json({ error: 'The monitoring station changed. Reopen the entry before saving.' });
  return false;
}
reportsRouter.post('/references', async (req, res) => {
  if (!matchesSelected(req, res)) return;
  const { t, note } = req.body;
  if (
    !Number.isInteger(t) ||
    !bounded(t, Date.UTC(2000, 0, 1), Date.now()) ||
    typeof note !== 'string' ||
    note.length > 2000
  ) {
    res.status(400).json({
      error: 'Choose the current time or an earlier time and a note under 2,001 characters.',
    });
    return;
  }
  const site = siteOf(res);
  const owner = accountOf(res).id;
  if (!(await prepareSnapshot(res))) return;
  const conditions = captureConditions(site, t);
  saveReference(owner, site.id, t, note.trim(), conditions);
  res.status(201).json({ t });
  publish(owner, 'all');
});

const reportId = /^[a-f0-9-]{36}$/;
async function saveReport(req: Request, res: Response) {
  if (!matchesSelected(req, res)) return;
  const id = req.params.id;
  const owner = accountOf(res).id;
  const site = siteOf(res).id;
  const originalTime =
    id && reportId.test(String(id)) ? storedReportTime(String(id), owner, site) : undefined;
  if (id && originalTime === undefined) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  const {
    t,
    degree = 'unspecified',
    depth = null,
    onset = null,
    peak = null,
    dry = null,
    notes = '',
    photo,
    removePhoto,
  } = req.body ?? {};
  const isTime = (value: unknown): value is number =>
    Number.isInteger(value) && bounded(value, Date.UTC(2000, 0, 1), Date.now() + 5 * 60_000);
  const timeOrder = [onset, peak, dry].filter(value => value !== null);
  if (
    !isTime(t) ||
    !Object.hasOwn(degrees, String(degree)) ||
    (depth !== null && !bounded(depth, 0, 240)) ||
    ![onset, peak, dry].every(value => value === null || isTime(value)) ||
    timeOrder.some((value, i) => i > 0 && value < timeOrder[i - 1]) ||
    typeof notes !== 'string' ||
    notes.length > 2000 ||
    ((degree === 'dry' || degree === 'unspecified') &&
      (onset !== null || peak !== null || dry !== null || depth !== null))
  ) {
    res
      .status(400)
      .json({ error: 'Check the observation date, depth and the order of the flood times.' });
    return;
  }
  let bytes: Buffer | null = null;
  if (photo != null) {
    if (typeof photo !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo)) {
      res.status(400).json({ error: 'Choose a JPEG photograph.' });
      return;
    }
    bytes = Buffer.from(photo, 'base64');
    if (
      bytes.length > 5_000_000 ||
      bytes.length < 5 ||
      bytes[0] !== 255 ||
      bytes[1] !== 216 ||
      bytes[2] !== 255
    ) {
      res.status(400).json({ error: 'Choose a JPEG photograph under 5 MB.' });
      return;
    }
  }
  if (t !== originalTime && !(await prepareSnapshot(res))) return;
  const record: Omit<Report, 'photo' | 'gauge'> = {
    id: String(id ?? randomUUID()),
    t,
    degree,
    depth,
    onset,
    peak,
    dry,
    notes: notes.trim(),
    conditions: captureConditions(siteOf(res), t),
  };
  writeReport(
    owner,
    site,
    record,
    bytes ? { mime: 'image/jpeg', bytes } : null,
    Boolean(removePhoto),
  );
  res.status(id ? 200 : 201).json({ id: record.id });
  publish(owner, 'all');
}
reportsRouter.post('/reports', saveReport);
reportsRouter.put('/reports/:id', saveReport);
reportsRouter.get('/reports/:id/photo', (req, res) => {
  const item = reportPhoto(req.params.id, accountOf(res).id, siteOf(res).id);
  if (!item?.photo) {
    res.sendStatus(404);
    return;
  }
  res.type(item.mime).send(Buffer.from(item.photo));
});
