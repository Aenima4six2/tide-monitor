import { storeCacheValue } from './retention.ts';
import { db } from './database.ts';
import type { TideCoverage } from '../../shared/snapshots.ts';

export function cached<T>(key: string): { t: number; value: T } | null {
  const record = db.prepare('SELECT t,value FROM cache WHERE key=?').get(key) as
    | { t: number; value: string }
    | undefined;
  return record ? { t: record.t, value: JSON.parse(record.value) as T } : null;
}

export function cache(key: string, value: unknown, t = Date.now()) {
  storeCacheValue(key, value, t);
}

export function cacheFeed(key: string, value: unknown, coverage?: TideCoverage) {
  if (!coverage) return cache(key, value);
  db.exec('BEGIN');
  try {
    cache(key, value);
    cache(key + 'Coverage', coverage);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
