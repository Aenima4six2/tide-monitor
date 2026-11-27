import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Site } from '../../shared/stations.ts';
import { DAY } from '../../shared/time.ts';

test('NOAA capabilities recover after an outage without changing a saved datum', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tide-coops-'));
  process.env.DATA_DIR = dir;
  process.env.LOCAL_STATIONS_JSON = '';
  const { db } = await import('../storage/database.ts');
  const { cache, cached } = await import('../storage/cache.ts');
  const { saveSite } = await import('../storage/settings.ts');
  const { hasReferenceDatum, resolveSite, selectedSite } = await import('./catalog.ts');
  const getTime = Date.now;
  const fetchOriginal = globalThis.fetch;
  let now = getTime();
  let tideDirectoryUp = false;
  let waterDirectoryUp = true;
  let moreObserved = false;
  const row = (id: string) => ({ id, lat: 40, lng: -74, name: id, state: 'NJ' });
  Date.now = () => now;
  globalThis.fetch = async request => {
    const url = new URL(String(request));
    if (url.pathname.endsWith('/datums.json'))
      return Response.json({
        datums: url.pathname.includes('0000004')
          ? null
          : url.pathname.includes('0000006')
            ? [{ name: 'NAVD88' }]
            : [{ name: 'NAVD88' }, { name: 'MLLW' }],
      });
    if (url.searchParams.get('type') === 'waterlevels')
      return waterDirectoryUp
        ? Response.json({
            stations: [
              '0000001',
              '0000002',
              '0000003',
              '0000004',
              ...(moreObserved ? ['0000005', '0000006'] : []),
            ].map(row),
          })
        : new Response(null, { status: 503 });
    assert.equal(url.searchParams.get('type'), 'tidepredictions');
    return tideDirectoryUp
      ? Response.json({
          stations: [
            { ...row('0000001'), type: 'R' },
            { ...row('0000002'), type: 'S' },
            { ...row('0000003'), type: 'S' },
            { ...row('0000005'), type: 'R' },
            { ...row('0000006'), type: 'R' },
          ],
        })
      : new Response(null, { status: 503 });
  };
  try {
    const sample: Site = {
      id: 'noaa-0000001',
      stationId: '0000001',
      product: 'noaa',
      name: 'Sample',
      region: 'New Jersey',
      agency: 'NOAA CO-OPS',
      datum: 'NAVD88',
      latitude: 40,
      longitude: -74,
      timezone: 'America/New_York',
      url: '',
    };
    const subordinate: Site = { ...sample, id: 'noaa-0000002', stationId: '0000002' };
    saveSite('test', sample);
    cache('station/' + sample.id, sample);
    cache('station/' + subordinate.id, subordinate);
    assert.equal((await resolveSite(sample.id))?.prediction, undefined);
    const duringOutage = await resolveSite('noaa-0000003');
    assert.equal(duringOutage?.datum, 'NAVD88');
    assert.equal(duringOutage?.prediction, undefined);
    assert.equal(duringOutage?.predictionOnly, false);
    assert.ok(cached('station/noaa-0000003'));

    tideDirectoryUp = true;
    now += 31_000;
    assert.equal((await resolveSite(sample.id))?.prediction, 'H');
    assert.equal(selectedSite('test')?.prediction, 'H');
    assert.equal(selectedSite('test')?.datum, 'NAVD88');
    assert.equal((await resolveSite(subordinate.id))?.datum, 'NAVD88');
    assert.equal((await resolveSite(subordinate.id))?.prediction, undefined);
    assert.equal((await resolveSite('noaa-0000003'))?.datum, 'NAVD88');
    assert.equal((await resolveSite('noaa-0000003'))?.prediction, undefined);
    assert.equal(await hasReferenceDatum('0000003'), true);
    assert.equal(await resolveSite('noaa-0000004'), null);

    waterDirectoryUp = false;
    now += DAY + 1;
    const tideOnly = await resolveSite('noaa-0000005');
    assert.ok(tideOnly);
    assert.equal(tideOnly.prediction, 'H');
    assert.equal(tideOnly.datum, 'MLLW');
    assert.equal(tideOnly.predictionOnly, true);
    assert.equal((await resolveSite('noaa-0000006'))?.predictionOnly, true);
    saveSite('test', tideOnly);

    waterDirectoryUp = true;
    moreObserved = true;
    now += 31_000;
    assert.equal((await resolveSite('noaa-0000005'))?.predictionOnly, false);
    assert.equal(selectedSite('test')?.predictionOnly, false);
    assert.equal(selectedSite('test')?.datum, 'MLLW');
    assert.equal((await resolveSite('noaa-0000006'))?.predictionOnly, true);
    assert.equal((await resolveSite('noaa-0000006'))?.datum, 'MLLW');
  } finally {
    Date.now = getTime;
    globalThis.fetch = fetchOriginal;
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
