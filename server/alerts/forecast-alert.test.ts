import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultSettings } from '../../shared/settings.ts';
import { HOUR } from '../../shared/time.ts';
import type { Feed } from '../../shared/water.ts';
import { forecastDeparture } from '../forecasting/model.ts';

test('compares at forecast time and skips future gaps and past forecasts', () => {
  const min = 60_000;
  const baseline = [
    { t: 0, v: 0 },
    { t: 10 * min, v: 2 },
    { t: HOUR, v: 1 },
  ];
  const future = [
    { t: 0, v: 10 },
    { t: 5 * min, v: 2 },
    { t: 30 * min, v: 10 },
  ];
  assert.deepEqual(forecastDeparture(future, baseline, 0), {
    point: future[1],
    expected: 1,
    excess: 1,
  });
});

test('sends a single baseline alert per episode and stays quiet through normal tides and data outages', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tide-alert-'));
  process.env.DATA_DIR = dir;
  const { db } = await import('../storage/database.ts');
  const { sendAlerts, sendStationAlerts } = await import('./discord.ts');
  const original = globalThis.fetch;
  const sent: string[] = [];
  globalThis.fetch = async (_url, init) => {
    sent.push(JSON.parse(String(init?.body)).content);
    return new Response(null, { status: 204 });
  };
  try {
    const account = { id: 'qa', webhook: 'https://discord.com/api/webhooks/123/test' };
    let now = Date.now();
    async function tick(excess: number, current = true) {
      const t = now + HOUR;
      const baseline = [{ t, v: 2 }];
      const forecast = [{ t, v: 2 + excess, low: 1 + excess, high: 3 + excess }];
      const feed: Feed = { state: current ? 'current' : 'stale', latest: now, fetchedAt: now };
      await sendAlerts(
        {
          now,
          settings: defaultSettings,
          feeds: { mouth: feed },
          forecast,
          localTide: baseline,
          levels: { mouth: [], upstream: [], reference: [] },
          tides: [],
          referenceTide: [],
          referenceModel: [],
          skill: [],
          window: null,
          property: null,
          recovery: null,
          percentile: null,
          residual: null,
          weather: null,
          flow: null,
          alerts: [],
        },
        account,
        { id: 'test-estuary', name: 'Test estuary' },
      );
      await sendStationAlerts(
        {
          now,
          settings: defaultSettings,
          site: {
            product: 'noaa',
            id: 'qa',
            name: 'QA',
            datum: 'MLLW',
            agency: 'NOAA',
            region: '',
            timezone: 'UTC',
            latitude: 0,
            longitude: 0,
            stationId: 'qa',
            url: '',
          },
          feeds: { modeled: feed, astronomical: feed },
          modeled: forecast,
          astronomical: baseline,
          tides: [],
          observed: [],
          alerts: [],
        },
        account,
      );
      now += 13 * HOUR;
    }
    await tick(-1);
    await tick(0.4);
    assert.equal(sent.length, 0);
    await tick(1);
    await tick(1.2);
    await tick(0, false);
    await tick(0.7);
    await tick(1);
    assert.equal(sent.length, 2);
    await tick(0.1);
    await tick(1);
    assert.equal(sent.length, 4);

    const feed: Feed = { state: 'current', latest: now, fetchedAt: now };
    const forecast = [
      { t: now + HOUR, v: 1.8, low: 1.6, high: 1.9 },
      { t: now + 2 * HOUR, v: 1.6, low: 1.4, high: 2.1 },
    ];
    await sendAlerts(
      {
        now,
        settings: {
          ...defaultSettings,
          alertMode: 'custom',
          threshold: 2,
          margin: 0,
          notifications: { ...defaultSettings.notifications, threshold: false },
        },
        feeds: {
          mouth: feed,
          reference: { ...feed, state: 'unavailable' },
          alerts: feed,
          tides: feed,
        },
        forecast,
        localTide: [],
        levels: { mouth: [{ t: now, v: 1 }], upstream: [], reference: [] },
        tides: [],
        referenceTide: [],
        referenceModel: [],
        skill: [],
        window: null,
        property: null,
        recovery: null,
        percentile: null,
        residual: null,
        weather: null,
        flow: null,
        alerts: [],
      },
      account,
      { id: 'test-estuary', name: 'Test estuary' },
    );
    assert.equal(sent.length, 5);
    assert.match(sent.at(-1)!, /2\.10 ft/);
  } finally {
    globalThis.fetch = original;
    db.close();
    rmSync(dir, { recursive: true });
  }
});
