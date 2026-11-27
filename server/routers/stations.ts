import { groupRoles } from '../../shared/stations.ts';
import type { GroupRole } from '../../shared/stations.ts';
import { groupOptions, buildGroup } from '../stations/groups.ts';
import { savedGroups, savedGroup, saveGroup } from '../storage/station-groups.ts';
import express from 'express';
import { saveSite } from '../storage/settings.ts';
import { publish } from '../events.ts';
import { catalog, resolveSite, searchStations, selectedSite } from '../stations/catalog.ts';
import { accountOf } from '../middleware/account.ts';

export const stationsRouter = express.Router();
stationsRouter.get('/site', (_req, res) => res.json(selectedSite(accountOf(res).id)));

stationsRouter.get('/stations', async (req, res) => {
  if (req.query.q === undefined) {
    res.json(await catalog());
    return;
  }
  const { q, source = 'noaa' } = req.query;
  if (
    typeof q !== 'string' ||
    q.length > 100 ||
    typeof source !== 'string' ||
    !['noaa', 'nws', 'usgs'].includes(source)
  ) {
    res.status(400).json({ error: 'Invalid station search.' });
    return;
  }
  res.json(await searchStations(q.trim(), source));
});
stationsRouter.put('/site', async (req, res) => {
  const id = req.body?.id;
  const site =
    typeof id === 'string' &&
    (req.body?.group === true ? savedGroup(accountOf(res).id, id) : await resolveSite(id));
  if (!site) {
    res.status(404).json({ error: 'Station not found with supported water-level data.' });
    return;
  }
  saveSite(accountOf(res).id, site);
  res.json(selectedSite(accountOf(res).id));
  publish(accountOf(res).id, 'all');
});

stationsRouter.get('/station-groups', (_req, res) => {
  res.json(savedGroups(accountOf(res).id));
});
stationsRouter.get('/station-groups/options', async (req, res) => {
  const { role, q = '', stage = '' } = req.query;
  if (
    !groupRoles.includes(role as GroupRole) ||
    typeof q !== 'string' ||
    q.length > 100 ||
    typeof stage !== 'string' ||
    stage.length > 5
  ) {
    res.status(400).json({ error: 'Invalid station search.' });
    return;
  }
  try {
    res.json(await groupOptions(role as GroupRole, q.trim(), stage));
  } catch {
    res.status(503).json({
      error: 'This station directory could not be reached. Try again or enter the station ID.',
    });
  }
});
stationsRouter.put('/station-group', async (req, res) => {
  const owner = accountOf(res).id;
  const current = selectedSite(owner);
  const matches = (site: typeof current) =>
    (site?.id ?? null) === req.body?.site &&
    (site?.product === 'local' ? (site.sourceRevision ?? null) : null) === req.body?.revision;
  if (!matches(current)) {
    res.status(409).json({ error: 'The selected station group changed. Reopen the editor.' });
    return;
  }
  let group;
  try {
    group = await buildGroup(owner, current, req.body?.sources, req.body?.name);
  } catch {
    res.status(422).json({
      error: 'A station could not be verified with its provider. Check the IDs or try again.',
    });
    return;
  }
  if (typeof group === 'string') {
    res.status(422).json({ error: group });
    return;
  }
  if (!matches(selectedSite(owner))) {
    res.status(409).json({ error: 'The selected station group changed. Reopen the editor.' });
    return;
  }
  saveGroup(owner, group);
  res.json(group);
  publish(owner, 'all');
});
