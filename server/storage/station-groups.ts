import type { LocalSite } from '../../shared/stations.ts';
import { db } from './database.ts';
import { saveSite } from './settings.ts';

db.exec(
  'CREATE TABLE IF NOT EXISTS station_groups (owner TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(owner,id))',
);
export function savedGroup(owner: string, id: string): LocalSite | null {
  const row = db.prepare('SELECT value FROM station_groups WHERE owner=? AND id=?').get(owner, id);
  return row ? JSON.parse(String(row.value)) : null;
}
export function savedGroups(owner: string): LocalSite[] {
  return db
    .prepare('SELECT value FROM station_groups WHERE owner=? ORDER BY id')
    .all(owner)
    .map(row => JSON.parse(String(row.value)));
}
export function saveGroup(owner: string, site: LocalSite) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      'INSERT INTO station_groups(owner,id,value) VALUES(?,?,?) ON CONFLICT(owner,id) DO UPDATE SET value=excluded.value',
    ).run(owner, site.id, JSON.stringify(site));
    saveSite(owner, site);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
