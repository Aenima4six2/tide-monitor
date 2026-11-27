import { historyCutoff } from '../../shared/retention.ts';
import { db } from './database.ts';

const read = db.prepare("SELECT value FROM cache WHERE key='history-retention-months'");
let revision = 0;
export const retentionRevision = () => revision;
export const retentionMonths = () => Number(read.get()?.value ?? 0);
export const oldestReading = () => historyCutoff(retentionMonths());
const obsoleteScene = (key: string, cutoff: number) => {
  if (!key.startsWith('scene/')) return false;
  const day = Number(key.split('/').at(-2));
  return Number.isFinite(day) && day + 86_400_000 <= cutoff;
};
export function retainedCache(key: string, value: unknown, cutoff: number): unknown {
  if (!cutoff || !Array.isArray(value) || !value.length || key.endsWith('astronomicalBaseline'))
    return value;
  const first = value[0];
  if (!first || typeof first !== 'object') return value;
  const iso = new Date(cutoff).toISOString();
  if (typeof first.month === 'string') return value.filter(row => row.month >= iso.slice(0, 7));
  if (typeof first.day === 'string') return value.filter(row => row.day >= iso.slice(0, 10));
  if (typeof first.t === 'number' && typeof first.v === 'number')
    return value.filter(row => row.t >= cutoff);
  return value;
}
export function storeCacheValue(key: string, value: unknown, t: number) {
  const cutoff = oldestReading();
  if (cutoff && obsoleteScene(key, cutoff)) return;
  db.prepare(
    'INSERT INTO cache VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET t=excluded.t,value=excluded.value',
  ).run(key, t, JSON.stringify(retainedCache(key, value, cutoff)));
}
function prune(cutoff: number) {
  db.prepare('DELETE FROM levels WHERE t < ?').run(cutoff);
  const remove = db.prepare('DELETE FROM cache WHERE key=?'),
    update = db.prepare('UPDATE cache SET value=? WHERE key=?');
  const entry = db.prepare('SELECT value FROM cache WHERE key=?');
  for (const { key } of db
    .prepare("SELECT key FROM cache WHERE key LIKE 'scene/%' OR substr(value,1,1)='['")
    .all()) {
    const name = String(key);
    if (obsoleteScene(name, cutoff)) {
      remove.run(name);
      continue;
    }
    const items = JSON.parse(String(entry.get(name)?.value)),
      kept = retainedCache(name, items, cutoff);
    if (Array.isArray(kept) && kept.length !== items.length) update.run(JSON.stringify(kept), name);
  }
}
export function changeRetention(months: number) {
  const old = retentionMonths();
  if (old === months) return;
  db.prepare(
    "INSERT OR REPLACE INTO cache(key,t,value) VALUES('history-retention-months',?,?)",
  ).run(Date.now(), String(months));
  const cutoff = historyCutoff(months);
  if (cutoff) prune(cutoff);
  if (old && (!months || months > old)) {
    db.exec(`DELETE FROM cache WHERE key IN ('mouth-backfill', 'mouth-archive')
      OR key LIKE '%/mouth-backfill' OR key LIKE '%/mouth-archive'`);
    db.exec(
      "UPDATE cache SET t=0 WHERE key='monthly' OR key LIKE '%/monthly' OR key LIKE '%Daily'",
    );
  }
  revision++;
}
let checkedDay = '';
export function maintainRetention() {
  const day = new Date().toISOString().slice(0, 10);
  if (day === checkedDay) return;
  const cutoff = oldestReading();
  if (cutoff) {
    db.exec('BEGIN IMMEDIATE');
    try {
      prune(cutoff);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    compactHistory();
  }
  checkedDay = day;
}
export function compactHistory() {
  // A successful prune frees pages immediately. VACUUM also returns them to the filesystem.
  if (Number(db.prepare('PRAGMA freelist_count').get()?.freelist_count) > 0) {
    db.exec('VACUUM');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  }
}
