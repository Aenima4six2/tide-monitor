import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function bootDatabase(dir: string, legacySiteId?: string) {
  execFileSync(
    process.execPath,
    ['--input-type=module', '-e', 'import "./server/storage/database.ts";'],
    {
      env: {
        ...process.env,
        DATA_DIR: dir,
        LOCAL_STATIONS_JSON: legacySiteId ? JSON.stringify({ legacySiteId }) : '',
      },
    },
  );
}

test('imports old snapshots once with their saved readings and keeps original reports and photos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tide-log-'));
  const path = join(dir, 'previous-install.sqlite');
  const readings = [
    {
      station: 'Entrance',
      source: 'TST01',
      datum: 'MHHW',
      observed: { t: 1234, v: 1.01 },
      predicted: null,
    },
  ];
  try {
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE water_references(owner,site,t,note,readings);
      CREATE TABLE reports(id TEXT PRIMARY KEY,t INTEGER,degree TEXT,depth REAL,onset INTEGER,peak INTEGER,dry INTEGER,notes TEXT,mime TEXT,photo BLOB);
      INSERT INTO reports VALUES('old',4567,'dry',NULL,NULL,NULL,NULL,'dry near fence','image/jpeg',X'010203');`);
    old
      .prepare('INSERT INTO water_references VALUES(?,?,?,?,?)')
      .run('guest', 'other', 2500, 'High water', JSON.stringify(readings));
    old.close();
    bootDatabase(dir);
    bootDatabase(dir);
    const db = new DatabaseSync(path);
    try {
      assert.equal(db.prepare('SELECT count(*) AS n FROM reports').get()?.n, 2);
      const ref = db
        .prepare('SELECT * FROM reports WHERE owner=? AND site=?')
        .get('guest', 'other')!;
      assert.equal(ref.t, 2500);
      assert.equal(ref.notes, 'High water');
      assert.equal(ref.degree, 'unspecified');
      assert.deepEqual(JSON.parse(String(ref.conditions)), { readings });
      assert.equal(
        db.prepare("SELECT hex(photo) AS bytes FROM reports WHERE id='old'").get()?.bytes,
        '010203',
      );
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('repairs only unscoped primary rows in a canonical legacy database with known identity', () => {
  for (const source of ['explicit configuration', 'saved deployment', 'ordinary selection']) {
    const dir = mkdtempSync(join(tmpdir(), 'tide-canonical-log-'));
    const db = new DatabaseSync(join(dir, 'tide-monitor.sqlite'));
    try {
      db.exec(`CREATE TABLE cache(key TEXT PRIMARY KEY,t INTEGER,value TEXT);
        CREATE TABLE reports(id TEXT PRIMARY KEY,t INTEGER,degree TEXT,depth REAL,onset INTEGER,peak INTEGER,dry INTEGER,notes TEXT,mime TEXT,photo BLOB,owner TEXT,site TEXT,conditions TEXT);
        INSERT INTO reports VALUES
          ('blank',4567,'dry',NULL,NULL,NULL,NULL,'dry near fence','image/jpeg',X'010203','primary','','{"readings":[]}'),
          ('group',4567,'dry',NULL,NULL,NULL,NULL,'already scoped',NULL,NULL,'primary','other-group',NULL),
          ('account',4567,'dry',NULL,NULL,NULL,NULL,'unscoped other account',NULL,NULL,'guest','',NULL);
      `);
      if (source !== 'explicit configuration') {
        db.prepare("INSERT INTO cache VALUES('currentSite/primary', 0, ?)").run(
          JSON.stringify({
            id: 'known-gauge',
            product: 'local',
            sourceRevision: 'current-revision',
            archiveSources: source === 'saved deployment' ? { siteId: 'known-gauge' } : undefined,
          }),
        );
      }
      bootDatabase(dir, source === 'explicit configuration' ? 'known-gauge' : undefined);
      bootDatabase(dir, source === 'ordinary selection' ? undefined : 'changed-configuration');
      const scope = db.prepare('SELECT site FROM reports WHERE id=?');
      assert.equal(scope.get('blank')?.site, source === 'ordinary selection' ? '' : 'known-gauge');
      assert.equal(scope.get('group')?.site, 'other-group');
      assert.equal(scope.get('account')?.site, '');
      assert.equal(
        db
          .prepare("SELECT json_extract(value, '$') AS id FROM cache WHERE key='legacy-station-id'")
          .get()?.id,
        source === 'ordinary selection' ? undefined : 'known-gauge',
      );
      assert.equal(
        db.prepare("SELECT hex(photo) AS bytes FROM reports WHERE id='blank'").get()?.bytes,
        '010203',
      );
    } finally {
      db.close();
      rmSync(dir, { recursive: true });
    }
  }
});
