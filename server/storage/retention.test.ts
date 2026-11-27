import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { historyCutoff } from '../../shared/retention.ts';
import { DAY } from '../../shared/time.ts';

test('retention trims historical feeds, keeps personal records, and prevents old backfills from returning', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tide-retention-'));
  process.env.DATA_DIR = dir;
  const { db } = await import('./database.ts');
  try {
    const { saveLevels, levels, dailyLevels, observedArchive } = await import('./levels.ts');
    const { cached, cache } = await import('./cache.ts');
    const { changeRetention, retentionMonths, compactHistory } = await import('./retention.ts');
    const old = Date.UTC(2000, 0, 1),
      now = Date.now();
    // A station day starts at local midnight and can straddle midnight UTC.
    const first = Date.parse('2024-11-03T04:05:00Z');
    saveLevels('daily-test', [
      { t: first - 10 * 60_000, v: 99 },
      { t: first, v: 1 },
      { t: Date.parse('2024-11-04T04:55:00Z'), v: 3 },
      { t: Date.parse('2024-11-04T05:05:00Z'), v: 8 },
    ]);
    assert.deepEqual(
      dailyLevels(
        'daily-test',
        first + 10 * 60_000,
        Date.parse('2024-11-04T10:00:00Z'),
        'America/New_York',
      ),
      [
        { t: Date.UTC(2024, 10, 3), v: 2, high: 3 },
        { t: Date.UTC(2024, 10, 4), v: 8, high: 8 },
      ],
    );
    assert.equal(retentionMonths(), 0);
    // This rollback briefly entered November 1, then returned to October 31.
    const rollback = ['02:59', '03:00', '03:01', '04:00'].map((time, i) => ({
      t: Date.parse('2009-11-01T' + time + 'Z'),
      v: i + 1,
    }));
    saveLevels('midnight-rollback', rollback);
    assert.deepEqual(
      dailyLevels('midnight-rollback', rollback[0].t, rollback[3].t, 'America/Goose_Bay'),
      [
        { t: Date.UTC(2009, 9, 31), v: 2, high: 3 },
        { t: Date.UTC(2009, 10, 1), v: 3, high: 4 },
      ],
    );
    const boundary = first + 7 * DAY;
    const seam = [
      { t: first, v: 1 },
      { t: boundary - 1, v: 2 },
      { t: boundary, v: 3 },
      { t: boundary + 1, v: 4 },
    ];
    saveLevels('batch-test', seam);
    assert.deepEqual(observedArchive('primary', 'site', 'batch-test', first, boundary + 1, DAY), [
      seam[0],
      { ...seam[1], breakBefore: true },
      seam[3],
    ]);
    assert.equal(historyCutoff(1, Date.UTC(2024, 2, 31)), Date.UTC(2024, 1, 29));
    const points = [
      { t: old, v: 1 },
      { t: now, v: 2 },
    ];
    saveLevels('gauge', points);
    cache('gauge/monthly', [
      { month: '2000-01', v: 1 },
      { month: new Date(now).toISOString().slice(0, 7), v: 2 },
    ]);
    cache('gauge/astronomicalBaseline', points);
    cache('scene/gauge/' + old + '/tides', points);
    db.prepare(
      "INSERT INTO reports(id,t,degree,notes,photo,conditions) VALUES('old',?,'dry','note',X'1234','{}')",
    ).run(old);
    changeRetention(1);
    compactHistory();
    saveLevels('gauge', points, true);
    cache('gauge/upstreamDaily', [{ day: '2000-01-01', value: 2 }]);
    assert.deepEqual(
      levels('gauge').map(r => r.t),
      [now],
    );
    assert.equal(cached<unknown[]>('gauge/monthly')?.value.length, 1);
    assert.deepEqual(cached('gauge/upstreamDaily')?.value, []);
    assert.equal(cached('scene/gauge/' + old + '/tides'), null);
    assert.deepEqual(cached('gauge/astronomicalBaseline')?.value, points);
    assert.equal(
      db.prepare("SELECT hex(photo) AS p FROM reports WHERE notes='note' AND conditions='{}'").get()
        ?.p,
      '1234',
    );
    cache('nws/gauge/mouth-backfill', now);
    cache('nws/gauge/mouth-archive', { cursor: now });
    changeRetention(0);
    assert.equal(cached('nws/gauge/mouth-backfill'), null);
    assert.equal(cached('nws/gauge/mouth-archive'), null);
    saveLevels('gauge', points, true);
    assert.equal(levels('gauge').length, 2);

    const { refresh } = await import('../monitoring/local.ts');
    const { localKey, makeProfile, withLocalSite } = await import('../stations/local-profile.ts');
    const { stubFeeds } = await import('../../e2e/support/feed-fixtures.ts');
    const { site } = makeProfile({
      name: 'Sample',
      region: 'Test',
      stage: 'TST01',
      reference: '0000001',
      tides: '0000002',
      usgs: '00000001',
      weather: 'KTST',
      latitude: 40,
      longitude: -74,
    });
    const originalFetch = globalThis.fetch;
    stubFeeds();
    const fixtures = globalThis.fetch;
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const starts: number[] = [];
    globalThis.fetch = async (request, options) => {
      const url = new URL(String(request));
      if (!url.pathname.endsWith('/hml.py')) return fixtures(request, options);
      starts.push(Date.parse(url.searchParams.get('sts')!));
      entered.resolve();
      await release.promise;
      return new Response('station,valid,label,value\n');
    };
    try {
      await withLocalSite('test', site, async () => {
        const key = localKey('mouth-archive');
        changeRetention(1);
        cache(key, now - 3 * DAY);
        const pending = refresh('test');
        await entered.promise;
        changeRetention(3);
        release.resolve();
        await pending;
        await new Promise<void>(resolve => setImmediate(resolve));
        assert.equal(cached(key), null);

        const earliest = historyCutoff(3);
        await refresh('test');
        await new Promise<void>(resolve => setImmediate(resolve));
        assert.equal(starts.length, 2);
        assert.equal(starts[0], now - 3 * DAY);
        assert.ok(starts[1] >= earliest && starts[1] <= historyCutoff(3));
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
