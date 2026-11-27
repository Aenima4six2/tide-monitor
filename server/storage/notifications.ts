import { db } from './database.ts';

const sent = db.prepare('SELECT state,sent FROM notifications WHERE key=?');
const save = db.prepare(
  'INSERT INTO notifications VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET state=excluded.state,sent=excluded.sent',
);

export function lastNotification(key: string) {
  return sent.get(key) as { state: string; sent: number } | undefined;
}

export function clearNotification(key: string) {
  db.prepare("UPDATE notifications SET state='clear' WHERE key=? AND state<>'clear'").run(key);
}

export function recordNotification(key: string, state: string, timestamp: number) {
  save.run(key, state, timestamp);
}
