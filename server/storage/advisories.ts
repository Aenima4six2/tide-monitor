import { createHash } from 'node:crypto';
import type { Advisory } from '../../shared/water.ts';
import { db } from './database.ts';
db.exec(
  'CREATE TABLE IF NOT EXISTS dismissed_advisories (owner TEXT,site TEXT,version TEXT,ends INTEGER NOT NULL,PRIMARY KEY(owner,site,version))',
);
export const advisoryVersion = (alert: Advisory) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        alert.id,
        alert.ends,
        alert.event,
        alert.headline,
        alert.description,
        alert.instruction,
        alert.sender,
        alert.area,
      ]),
    )
    .digest('hex');

export function visibleAdvisories(alerts: Advisory[], owner: string, site: string) {
  db.prepare('DELETE FROM dismissed_advisories WHERE ends<=?').run(Date.now());
  const hidden = new Set(
    db
      .prepare('SELECT version FROM dismissed_advisories WHERE owner=? AND site=?')
      .all(owner, site)
      .map(row => row.version),
  );
  return alerts
    .map(alert => ({ ...alert, version: advisoryVersion(alert) }))
    .filter(alert => !hidden.has(alert.version));
}
export function dismissAdvisory(owner: string, site: string, alert: Advisory) {
  db.prepare(
    'INSERT OR IGNORE INTO dismissed_advisories(owner,site,version,ends) VALUES(?,?,?,?)',
  ).run(owner, site, advisoryVersion(alert), alert.ends);
}
