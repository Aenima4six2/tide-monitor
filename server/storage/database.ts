import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const directory = resolve(process.env.DATA_DIR || 'data');
mkdirSync(directory, { recursive: true });
const filename = 'tide-monitor.sqlite';
const older = existsSync(resolve(directory, filename))
  ? []
  : readdirSync(directory, { withFileTypes: true }).filter(
      file => file.isFile() && file.name.endsWith('.sqlite'),
    );
if (older.length > 1)
  throw new Error(
    'Multiple databases in DATA_DIR. Specify the intended file as tide-monitor.sqlite.',
  );
export const db = new DatabaseSync(resolve(directory, older[0]?.name ?? filename));
db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS levels (station TEXT NOT NULL, t INTEGER NOT NULL, v REAL NOT NULL, PRIMARY KEY (station, t));
  CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, t INTEGER NOT NULL, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY, t INTEGER NOT NULL, degree TEXT NOT NULL, depth REAL,
    onset INTEGER, peak INTEGER, dry INTEGER, notes TEXT NOT NULL, mime TEXT, photo BLOB
  );
  CREATE TABLE IF NOT EXISTS notifications (key TEXT PRIMARY KEY, state TEXT NOT NULL, sent INTEGER NOT NULL);

`);
function legacyIdentity() {
  const get = db.prepare('SELECT value FROM cache WHERE key=?');
  const id = (value: unknown) =>
    typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value) ? value : undefined;
  function decode(value: unknown) {
    try {
      return typeof value === 'string' ? JSON.parse(value) : null;
    } catch {
      return null;
    }
  }
  const persisted = id(decode(get.get('legacy-station-id')?.value));
  const oldFilename = older[0]?.name.slice(0, -'.sqlite'.length);
  const configured = id(decode(process.env.LOCAL_STATIONS_JSON)?.legacySiteId);
  const site = decode(get.get('currentSite/primary')?.value);
  // An ordinary station selection after setup does not establish ownership of an older archive.
  const deployment =
    site?.product === 'local' && (!site.sourceRevision || site.archiveSources?.siteId === site.id)
      ? id(site.id)
      : undefined;
  return persisted ?? oldFilename ?? configured ?? deployment;
}

export let legacySite: string | undefined;
db.exec('BEGIN IMMEDIATE');
try {
  legacySite = legacyIdentity();
  const columns = new Set(
    db
      .prepare('PRAGMA table_info(reports)')
      .all()
      .map(col => col.name),
  );
  if (!columns.has('owner'))
    db.exec("ALTER TABLE reports ADD COLUMN owner TEXT NOT NULL DEFAULT 'primary'");
  if (!columns.has('site')) db.exec("ALTER TABLE reports ADD COLUMN site TEXT NOT NULL DEFAULT ''");
  db.exec('CREATE INDEX IF NOT EXISTS reports_scope ON reports(owner,site,t)');

  // Preserve readings saved by older snapshot clients. Only import them once.
  if (!columns.has('conditions')) {
    db.exec('ALTER TABLE reports ADD COLUMN conditions TEXT');
    const insert = db.prepare(
      "INSERT INTO reports (id,owner,site,t,degree,notes,conditions) VALUES (?,?,?,?,'unspecified',?,?)",
    );
    const legacy = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='water_references'")
      .get();
    for (const ref of legacy ? db.prepare('SELECT * FROM water_references').all() : []) {
      insert.run(
        randomUUID(),
        ref.owner,
        ref.site,
        ref.t,
        ref.note,
        JSON.stringify({ readings: JSON.parse(String(ref.readings)) }),
      );
    }
  }
  if (legacySite) {
    db.prepare("UPDATE reports SET site=? WHERE owner='primary' AND site=''").run(legacySite);
    db.prepare("INSERT OR IGNORE INTO cache VALUES('legacy-station-id',?,?)").run(
      Date.now(),
      JSON.stringify(legacySite),
    );
  }
  db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
}
