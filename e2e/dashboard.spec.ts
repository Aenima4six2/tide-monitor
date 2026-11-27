import type { Page } from '@playwright/test';
import { test, expect } from './support/test.ts';

async function overview(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Tide & flood monitoring' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Water levels', exact: true })).toBeVisible();
}

test('compares matched readings and opens issued weather statements', async ({ page }) => {
  // Hold the comparison at midday, including when the suite runs before the first reading of a day.
  await page.route('**/api/dashboard', async route => {
    const response = await route.fetch();
    const payload = await response.json();
    const today = Date.UTC(2026, 6, 16, 16, 12);
    const yesterday = today - 86_400_000;
    payload.local.now = today;
    payload.local.levels.mouth = [
      { t: yesterday, v: 2.11 },
      { t: today, v: 0.98 },
    ];
    payload.local.levels.reference = [
      { t: yesterday, v: 3 },
      { t: today, v: 2 },
    ];
    payload.local.referenceTide = [
      { t: yesterday, v: 1.5 },
      { t: today, v: 1.25 },
    ];
    await route.fulfill({ response, json: payload });
  });
  await overview(page);
  const title = 'Water level change since yesterday';
  const change = page.locator('details').filter({ has: page.getByText(title, { exact: true }) });
  const toggle = change.getByText(title, { exact: true });
  const statements = change.getByText('Recent NWS weather statements', { exact: true });
  await expect(toggle).toBeVisible();
  await expect(change).not.toHaveAttribute('open');
  await expect(statements).toBeHidden();
  await toggle.focus();
  await toggle.press('Enter');
  await expect(change).toContainText('fell 1.13 ft');
  await expect(change).toContainText('0.98 ft MHHW');
  await expect(change).toContainText('predicted tide fell 0.25 ft');
  await expect(change).toContainText('Measured minus predicted fell 0.75 ft');
  await expect(change).toContainText('At the reference gauge');
  await expect(change).toContainText('NOAA’s predicted tide');
  await change.getByRole('button', { name: 'Local advisory · Coastal Flood Advisory' }).click();
  await expect(page.getByRole('dialog')).toContainText('Low-lying streets may flood');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await statements.click();
  await change.getByText(/Coastal Flood Advisory · Cancellation/).click();
  await expect(change).toContainText('Water has receded below advisory levels.');
  await expect(change.getByRole('link', { name: 'Source statement from NWS' })).toHaveAttribute(
    'href',
    'https://api.weather.gov/alerts/qa-cancellation',
  );
  await toggle.click();
  await expect(change).not.toHaveAttribute('open');
  await expect(statements).toBeHidden();
});

test('displays live monitoring panels, readable charts, and responsive navigation', async ({
  page,
}) => {
  await overview(page);
  await expect(page).toHaveTitle('Tide Monitor');
  await expect(page.locator('.weather-grid')).toContainText('0.24 in');
  await expect(page.getByRole('region', { name: 'Weather advisory' })).toContainText(
    'Coastal Flood Advisory',
  );
  await expect(page.getByRole('heading', { name: 'Weather and river conditions' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Astronomical tides' })).toBeVisible();
  await expect(page.getByRole('img', { name: /Creek entrance time series.*MHHW/ })).toBeVisible();
  const canvas = page.locator('canvas');
  await expect
    .poll(() =>
      canvas.evaluate(element => {
        const graph = element as HTMLCanvasElement;
        return graph
          .getContext('2d')!
          .getImageData(0, 0, graph.width, graph.height)
          .data.some((v, i) => i % 4 === 3 && v > 0);
      }),
    )
    .toBe(true);
  await page.getByRole('button', { name: '24h', exact: true }).click();
  await expect(page.getByRole('button', { name: '24h', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Reference gauge' }).click();
  await expect(
    page.getByRole('img', { name: /Reference gauge time series.*NAVD88/ }),
  ).toBeVisible();
  const tide = page.getByRole('button', { name: 'NOAA astronomical tide' });
  await tide.click();
  await expect(tide).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Upstream gauge' }).click();
  await expect(page.getByRole('img', { name: /USGS gage datum/ })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);

  await page.getByRole('link', { name: 'History', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Compare creek entrance crests' })).toBeVisible();
  await page.getByRole('button', { name: 'Reference gauge' }).click();
  await page.getByRole('checkbox', { name: 'Remove the average seasonal cycle' }).check();
  await page.getByRole('button', { name: 'Annual' }).click();
  await expect(
    page.getByRole('img', { name: 'Seasonally adjusted water levels in feet' }),
  ).toBeVisible();
  await page.getByRole('button', { name: '1mo', exact: true }).click();
  await expect(page.getByText('Feet above NAVD88', { exact: true })).toBeVisible();
  await expect(page.getByText(/Feet above or below the long-run mean/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Annual', exact: true }).click();
  await expect(
    page.getByRole('checkbox', { name: 'Remove the average seasonal cycle' }),
  ).toBeChecked();
  await page.locator('.tide-list input').nth(0).check();
  await page.locator('.tide-list input').nth(1).check();
  await expect(page.getByText('The two selected crests differ by')).toContainText('0.31 ft');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
});

test('saves thresholds and Discord preferences per station and retains the water log', async ({
  page,
}) => {
  await overview(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  let settings = page.getByRole('dialog');
  await settings.getByLabel('Notify me about').selectOption('custom');
  await expect(settings.getByText('No webhook configured')).toBeVisible();
  await settings.getByLabel(/Site reference/).fill('1.27');
  await settings.getByLabel('NWS flood and storm advisories').uncheck();
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('status')).toHaveText('Settings saved');
  await expect(page.getByText('Your reference is 1.27 ft MHHW')).toBeVisible();

  await page.getByRole('button', { name: 'Add log entry' }).click();
  let form = page.getByRole('dialog');
  await form.getByText('Time and site conditions').click();
  await form.getByLabel('Flooding extent').selectOption('dry');
  await form.getByLabel('Notes').fill('Estuary field check');
  await form.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.getByText('Estuary field check')).toBeVisible();

  const choose = page.getByRole('button', { name: 'Choose a monitoring station' });
  await choose.click();
  let picker = page.getByRole('dialog');
  await picker.getByRole('searchbox').fill('Seattle Washington');
  await picker.getByRole('button', { name: /Seattle/ }).click();
  await expect(choose).toContainText('Seattle');
  await expect(page.getByRole('heading', { name: 'No entries yet' })).toBeVisible();
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(
    page.getByRole('img', { name: 'Seattle water levels in feet NAVD88' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'NOAA astronomical tide' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'NOAA model guidance' })).toBeVisible();
  await expect(page.getByText('America/Los Angeles', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  settings = page.getByRole('dialog');
  await settings.getByLabel('Notify me about').selectOption('custom');
  await expect(settings.getByLabel(/Site reference/)).toHaveValue('');
  await settings.getByRole('button', { name: 'Cancel' }).click();

  await choose.click();
  picker = page.getByRole('dialog');
  await picker.getByRole('searchbox').fill('00000001');
  await picker.getByRole('button', { name: 'Use USGS 00000001' }).click();
  await expect(choose).toContainText('Upstream gauge');
  await expect(page.getByRole('img', { name: /USGS gage datum/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'NOAA astronomical tide' })).toHaveCount(0);
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await expect(page.getByRole('img', { name: /historical levels.*USGS gage datum/ })).toBeVisible();

  await choose.click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Test estuary/ })
    .click();
  await page.getByRole('link', { name: 'Water log', exact: true }).click();
  await expect(page.getByText('Estuary field check')).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('dialog').getByLabel(/Site reference/)).toHaveValue('1.27');
  await expect(
    page.getByRole('dialog').getByLabel('NWS flood and storm advisories'),
  ).not.toBeChecked();
});

test('recovers from a failed refresh and marks delayed observations', async ({ page }) => {
  await page.route('**/api/dashboard', async route => {
    const response = await route.fetch();
    const payload = await response.json();
    payload.local.feeds.mouth.state = 'stale';
    await route.fulfill({ response, json: payload });
  });
  await page.route(
    '**/api/dashboard',
    route => route.fulfill({ status: 503, json: { error: 'QA feed temporarily unavailable' } }),
    { times: 1 },
  );
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('QA feed temporarily unavailable');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Water levels', exact: true })).toBeVisible();
  await expect(page.getByText('Delayed', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('switches between multi-year archives and live data for the selected gauge', async ({
  page,
}) => {
  await overview(page);
  await page.getByRole('button', { name: 'Reference gauge' }).click();
  for (const period of ['1mo', '3mo']) {
    await page.getByRole('button', { name: period, exact: true }).click();
    await expect(
      page.getByRole('img', { name: 'Reference gauge daily water levels in feet NAVD88' }),
    ).toBeVisible();
  }
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(
    page.getByRole('img', { name: 'Reference gauge monthly water levels in feet NAVD88' }),
  ).toBeVisible();
  await expect(page.getByText(/48 months with data/)).toBeVisible();
  await page.getByRole('button', { name: '5y', exact: true }).click();
  await expect(page.getByRole('button', { name: '5y', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Upstream gauge' }).click();
  await expect(
    page.getByRole('img', {
      name: /Upstream gauge monthly water levels in feet USGS gage datum/,
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: '48h' }).click();
  await expect(page.getByRole('slider')).toBeVisible();
});

test('saves installation history retention only on Save and offers recent daily history', async ({
  page,
  request,
}) => {
  await overview(page);
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  await settings.click();
  const retention = page.getByLabel(/Keep downloaded water-level history/);
  await expect(retention).toHaveValue('0');
  await retention.selectOption('3');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await (await request.get('/api/settings')).json()).retentionMonths).toBe(0);
  await settings.click();
  await retention.selectOption('1');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect((await (await request.get('/api/settings')).json()).retentionMonths).toBe(1);
  await page.getByRole('link', { name: 'History', exact: true }).click();
  for (const name of ['1mo', '3mo']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(
      page.getByRole('img', { name: /Creek entrance daily water levels/ }),
    ).toBeVisible();
  }
});
