import type { Request, Response, NextFunction } from 'express';
import { siteSelection, type Site } from '../../shared/stations.ts';
import { withLocalSite } from '../stations/local-profile.ts';
import { selectedSite } from '../stations/catalog.ts';
import { accountOf } from './account.ts';

export const siteOf = (res: Response) => res.locals.site as Site;
export function matchesSelected(req: Request, res: Response) {
  const selected = siteSelection(siteOf(res));
  if (
    req.body?.site === selected.site &&
    (req.body.revision === undefined || req.body.revision === selected.revision)
  )
    return true;
  res.status(409).json({ error: 'The monitoring station changed. Reopen the form before saving.' });
  return false;
}
export function requireSite(_req: Request, res: Response, next: NextFunction) {
  const site = selectedSite(accountOf(res).id);
  if (!site) {
    res.status(409).json({ error: 'Choose a monitoring station first.' });
    return;
  }
  res.locals.site = site;
  if (site.product === 'local') withLocalSite(accountOf(res).id, site, next);
  else next();
}
