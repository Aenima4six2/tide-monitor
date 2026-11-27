import { test, expect } from './support/test.ts';

test.use({ configured: false });

test('keeps historical tide predictions attached to the selected tide source', async ({
  request,
}) => {
  const sources = {
    stage: 'RIV01',
    usgs: '00000001',
    reference: '9447130',
    weather: 'KTST',
    tides: '0000042',
  };
  const create = await request.put('/api/station-group', {
    data: { site: null, revision: null, name: 'Harbor watch', sources },
  });
  expect(create.ok()).toBe(true);
  const original = await create.json();
  const settings = await (await request.get('/api/settings')).json();
  const scene = (revision: string) =>
    request.get('/api/scene-day', { params: { site: original.id, revision, date: '2024-02-01' } });
  expect((await (await scene(original.sourceRevision)).json()).tides[0]?.v).toBe(2.42);

  const update = await request.put('/api/station-group', {
    data: {
      site: original.id,
      revision: original.sourceRevision,
      name: 'Harbor watch',
      sources: { ...sources, tides: '9447130' },
    },
  });
  expect(update.ok()).toBe(true);
  const changed = await update.json();
  expect(changed.id).toBe(original.id);
  expect((await scene(original.sourceRevision)).status()).toBe(409);
  expect((await (await scene(changed.sourceRevision)).json()).tides[0]?.v).toBe(1.3);
  const stale = await request.put('/api/settings', {
    data: {
      ...settings.config,
      site: original.id,
      revision: original.sourceRevision,
      threshold: 1.42,
    },
  });
  expect(stale.status()).toBe(409);
});

test('requires an explicit first station and remembers it on direct visits', async ({
  page,
  request,
}) => {
  expect(await (await request.get('/api/site')).json()).toBeNull();
  for (const path of ['/api/dashboard', '/api/history', '/api/export/reports', '/api/scene-day']) {
    expect((await request.get(path)).status()).toBe(409);
  }
  const feeds: string[] = [];
  page.on('request', req => {
    if (/\/api\/(dashboard|history|scene-day)\b/.test(req.url())) feeds.push(req.url());
  });
  await page.goto('/#tv/history');
  await expect(page.getByRole('heading', { name: 'Choose your monitoring station' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Seattle/ })).toBeVisible();
  expect(feeds).toEqual([]);
  await page.getByRole('button', { name: /Seattle/ }).click();
  await expect(page.getByRole('button', { name: 'Choose a monitoring station' })).toContainText(
    'Seattle',
  );
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Water level history', exact: true }).first(),
  ).toBeVisible();
  expect(await (await request.get('/api/site')).json()).toMatchObject({ id: 'noaa-9447130' });
});

test('serves the favicon and loads its fonts under the production content policy', async ({
  page,
  request,
}) => {
  const response = await request.get('/favicon.ico');
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toMatch(/image\/(?:x-icon|vnd.microsoft.icon)/);
  expect(response.headers()['cache-control']).toContain('no-store');
  expect([...(await response.body()).subarray(0, 4)]).toEqual([0, 0, 1, 0]);
  const html = await page.goto('/');
  expect(html?.headers()['cache-control']).toContain('no-store');
  const bundlePath = await page.locator('script[type="module"][src]').first().getAttribute('src');
  expect((await request.get(bundlePath!)).headers()['cache-control']).toBe(
    'private, max-age=31536000, immutable',
  );
  expect((await request.get('/api/site')).headers()['cache-control']).toContain('no-store');
  await expect(page.getByRole('heading', { name: 'Choose your monitoring station' })).toBeVisible();
  expect(await page.locator('link[rel=icon]').getAttribute('href')).toBe('/favicon.ico');
  const fonts = await page.evaluate(async () => {
    const faces = await Promise.all(
      ['Manrope Variable', 'Space Grotesk Variable'].map(family =>
        document.fonts.load(`400 16px "${family}"`),
      ),
    );
    return faces.map(group => group.some(font => font.status === 'loaded'));
  });
  expect(fonts).toEqual([true, true]);
});

test('finds active river gauges and prediction-only stations by waterway, city, and ID', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const input = page.getByRole('searchbox');
  await input.fill('sample creek');
  await expect(page.getByRole('button', { name: /Sample Creek upstream.*USGS/i })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Sample Creek.*NOAA tide predictions/i }),
  ).toBeVisible();
  await input.fill('port example wa');
  await expect(page.getByRole('button', { name: /NWS river gauge.*RIV01/i })).toBeVisible();
  await input.fill('USGS-00000001');
  await expect(
    page.getByRole('button', { name: /Sample Creek upstream.*00000001/i }),
  ).toBeVisible();
  await input.fill('riv01');
  const match = page.getByRole('button', { name: /NWS river gauge.*RIV01/i });
  await expect(match).toBeVisible();
  await input.press('ArrowDown');
  await expect(match).toBeFocused();
  await match.press('Enter');
  const station = page.getByRole('button', { name: 'Choose a monitoring station' });
  await expect(station).toContainText('Sample Creek at Port Example');
  await expect(page.getByRole('img', { name: /water levels in feet MHHW/i })).toBeVisible();
  expect(
    (await (await request.get('/api/dashboard')).json()).station.observed.length,
  ).toBeGreaterThan(0);
  await station.click();
  await input.fill('0000042');
  await page.getByRole('button', { name: /NOAA tide predictions.*0000042/i }).click();
  await expect(page.getByRole('button', { name: 'Predicted highs and lows' })).toBeVisible();
  const tide = (await (await request.get('/api/dashboard')).json()).station;
  expect(tide.tides.length).toBeGreaterThan(0);
  expect(tide.observed).toEqual([]);
});

test('keeps available matches visible when another station provider fails', async ({ page }) => {
  await page.route('**/api/stations?*source=usgs', route =>
    route.fulfill({ status: 503, body: 'Unavailable' }),
  );
  await page.goto('/');
  const input = page.getByRole('searchbox');
  await input.fill('sample creek');
  await expect(page.getByRole('alert')).toContainText('USGS search is temporarily unavailable');
  await expect(page.getByRole('button', { name: /NWS river gauge.*RIV01/i })).toBeVisible();
});

test('chooses each source in setup, keeps it on reload, and edits a group without losing its log', async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Configure station group' }).click();
  await page.getByLabel('Group name').fill('Harbor watch');
  for (const [label, query, match] of [
    ['Primary water level', 'sample', 'RIV01'],
    ['Upstream water level and flow', 'sample', '00000001'],
    ['Reference water level', 'Seattle', '9447130'],
    ['Tide predictions', 'Sample', '0000042'],
    ['Weather observations', '', 'KTST'],
  ]) {
    const input = page.getByRole('textbox', { name: new RegExp('^' + label) });
    await input.focus();
    if (query) await input.fill(query);
    await page
      .getByRole('group', { name: label + ' matches' })
      .getByRole('button', { name: new RegExp(match) })
      .click();
  }
  await page.getByRole('button', { name: 'Save station group' }).click();
  await expect(page.getByRole('heading', { name: 'Weather and river conditions' })).toBeVisible();
  const site = async () => (await request.get('/api/site')).json();
  const original = await site();
  expect(original.sources).toEqual({
    stage: 'RIV01',
    usgs: '00000001',
    reference: '9447130',
    tides: '0000042',
    weather: 'KTST',
  });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Choose a monitoring station' })).toContainText(
    'Harbor watch',
  );
  await page.getByRole('button', { name: 'Add log entry' }).click();
  await page.getByLabel('Notes').fill('Original reading');
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.getByText('Original reading')).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Edit station group' }).click();
  const weather = page.getByRole('textbox', { name: /^Weather observations/ });
  await expect(weather).toHaveValue('KTST');
  await weather.fill('KALT');
  await page.getByRole('button', { name: 'Save station group' }).click();
  await expect(page.getByText('Original reading')).toBeVisible();
  await expect.poll(async () => (await site()).sources.weather).toBe('KALT');
  expect((await site()).id).toBe(original.id);
  const stale = await request.put('/api/station-group', {
    data: {
      site: original.id,
      revision: original.sourceRevision,
      name: 'Stale',
      sources: original.sources,
    },
  });
  expect(stale.status()).toBe(409);
  expect(
    await (
      await fetch(new URL('/api/station-groups', baseURL), {
        headers: {
          Authorization:
            'Basic ' + Buffer.from('qa-guest:tide-monitor-test-guest').toString('base64'),
        },
      })
    ).json(),
  ).toEqual([]);
  // Let the live station switch finish before testing persistence across a reload.
  await Promise.all([
    ...['/api/dashboard', '/api/history'].map(path =>
      page.waitForResponse(
        async response =>
          response.url().endsWith(path) &&
          response.ok() &&
          (await response.json()).site.id === 'noaa-9447130',
      ),
    ),
    request.put('/api/site', { data: { id: 'noaa-9447130' } }),
  ]);
  await expect(page.getByRole('button', { name: 'Choose a monitoring station' })).toContainText(
    'Seattle',
  );
  await page.reload();
  await page.getByRole('button', { name: 'Choose a monitoring station' }).click();
  await page.getByRole('button', { name: /Harbor watch · RIV01/ }).click();
  await expect(page.getByText('Original reading')).toBeVisible();
  expect((await site()).sources.weather).toBe('KALT');
});
