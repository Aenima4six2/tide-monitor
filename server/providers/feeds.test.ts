import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { makeProfile, withLocalSite } from '../stations/local-profile.ts';
import { mouthArchive } from './mesonet.ts';

const { site } = makeProfile({
  name: 'Sample',
  region: 'Test',
  stage: 'TST01',
  reference: '0000001',
  tides: 'TEC1603',
  usgs: '00000001',
  weather: 'KTST',
  latitude: 40,
  longitude: -74,
});

test('HML archive honors exact request times and handles a header-only batch', async () => {
  const start = Date.parse('2025-07-01T23:30:00Z');
  const end = Date.parse('2025-07-02T00:30:00Z');
  const original = globalThis.fetch;
  let empty = true;
  globalThis.fetch = async request => {
    const { searchParams } = new URL(String(request));
    assert.equal(searchParams.get('sts'), new Date(start).toISOString());
    assert.equal(searchParams.get('ets'), new Date(end).toISOString());
    return new Response(
      empty
        ? 'station,valid,label,value\n'
        : [
            'station,valid[UTC],Water Height (MHHW)[ft]',
            'TST01,2025-07-01 23:29,1',
            'TST01,2025-07-01 23:30,2',
            'TST01,2025-07-02 00:12,3',
            'TST01,2025-07-02 00:30,4',
          ].join('\n'),
    );
  };
  try {
    await withLocalSite('test', site, async () => {
      assert.deepEqual(await mouthArchive(start, end), []);
      empty = false;
      assert.deepEqual(await mouthArchive(start, end), [
        { t: start, v: 2 },
        { t: Date.parse('2025-07-02T00:12:00Z'), v: 3 },
      ]);
    });
  } finally {
    globalThis.fetch = original;
  }
});

test('gage history preserves the selected series, signed flows, and NOAA quality corrections', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tide-feeds-'));
  process.env.DATA_DIR = dir;
  const { db } = await import('../storage/database.ts');
  const { levels, saveLevels } = await import('../storage/levels.ts');
  const { waterLevels } = await import('./noaa.ts');
  const { creekFlow, dailyGageHeight } = await import('./usgs.ts');
  const original = globalThis.fetch;
  globalThis.fetch = async request => {
    const url = new URL(String(request));
    const series = (id: string, parent_time_series_id: string) => ({
      id,
      properties: { parent_time_series_id, unit_of_measure: 'ft' },
    });
    const row = (time_series_id: string, value: number) => ({
      properties: { time_series_id, value, unit_of_measure: 'ft', time: '2026-11-26' },
    });
    if (url.pathname.includes('/latest-continuous/'))
      return Response.json({
        features: [
          {
            properties: {
              time_series_id: 'flow',
              value: '-2150',
              unit_of_measure: 'ft^3/s',
              time: '2026-11-26T18:00:00Z',
            },
          },
        ],
        links: [],
      });
    if (url.pathname.includes('/time-series-metadata/'))
      return Response.json({
        features: [series('daily-a', 'continuous-a'), series('daily-b', 'continuous-b')],
        links: [],
      });
    assert.equal(url.searchParams.get('time_series_id'), 'daily-b');
    return Response.json({
      features: [row('daily-a', 10), row('daily-b', 1), row('daily-b', 1)],
      links: [],
    });
  };
  try {
    assert.deepEqual(await dailyGageHeight('00000001', 'continuous-b'), [
      { day: '2026-11-26', value: 1 },
    ]);
    assert.deepEqual(await withLocalSite('test', site, creekFlow), {
      t: Date.parse('2026-11-26T18:00:00Z'),
      v: -2150,
    });
    const original = waterLevels([
      { t: '2026-11-26 00:00', v: '1', f: '1,0,0,0', q: 'p' },
      { t: '2026-11-26 00:06', v: '2', f: '2,0,0,0', q: 'p' },
      { t: '2026-11-26 00:12', v: '3', f: '0,0,0,0', q: 'p' },
    ]);
    assert.equal(original.points.length, 3);
    saveLevels('test-noaa', original.points);
    const verified = waterLevels([
      { t: '2026-11-26 00:00', v: '1.1', f: '0,0,0,0', q: 'v' },
      { t: '2026-11-26 00:06', v: '2', f: '1,0,0,0', q: 'v' },
      { t: '2026-11-26 00:12', v: '3', f: '0,0,1,0', q: 'v' },
    ]);
    saveLevels('test-noaa', verified.points, false, verified.rejected);
    assert.deepEqual(
      levels('test-noaa', 0, Infinity).map(row => ({ ...row })),
      [{ t: Date.parse('2026-11-26T00:00:00Z'), v: 1.1 }],
    );
  } finally {
    globalThis.fetch = original;
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('NWS context follows pages and includes marine warnings and cancellations for the requested point', async t => {
  const { recentStatements } = await import('./nws.ts');
  const now = Date.UTC(2026, 6, 14, 12);
  const row = (name: string, type: string, sent: number) => ({
    id: 'https://api.weather.gov/alerts/' + encodeURIComponent(name),
    properties: {
      status: 'Actual',
      event: name,
      messageType: type,
      sent: new Date(sent).toISOString(),
      headline: name,
      areaDesc: 'Test bay',
      description: 'Test statement',
    },
  });
  t.mock.method(globalThis, 'fetch', async (request: string) => {
    const { searchParams } = new URL(request);
    assert.equal(searchParams.get('point'), '40.0000,-74.0000');
    assert.equal(searchParams.get('status'), 'actual');
    return Response.json(
      searchParams.has('cursor')
        ? {
            features: [
              row('Coastal Flood Advisory', 'Cancel', now - 1000),
              row('Gale Warning', 'Alert', now - 2 * 86400000),
            ],
          }
        : {
            features: [row('Heat Advisory', 'Alert', now), row('Storm Warning', 'Update', now)],
            pagination: { next: 'https://api.weather.gov/alerts?cursor=page2' },
          },
    );
  });
  const news = await recentStatements('40.0000,-74.0000', now - 86400000, now);
  assert.deepEqual(
    news.map(p => [p.event, p.type]),
    [
      ['Storm Warning', 'Update'],
      ['Coastal Flood Advisory', 'Cancel'],
    ],
  );
});
