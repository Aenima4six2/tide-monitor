import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { test, expect } from './support/test.ts';

async function openLog(page: Page) {
  await page.goto('/#water-log');
  await expect(
    page.getByRole('heading', { name: 'Water log', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No entries yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Add log entry' }).click();
  return page.getByRole('dialog');
}

test('saving immediately after setup captures the initial observation', async ({ request }) => {
  const site = await (await request.get('/api/site')).json();
  const response = await request.post('/api/reports', {
    data: { site: site.id, t: Date.now(), notes: 'First observation' },
  });
  expect(response.status()).toBe(201);
  const { id } = await response.json();
  const { history } = await (await request.get('/api/history')).json();
  const entry = history.reports.find((row: { id: string }) => row.id === id);
  expect(entry.conditions.readings[0].observed.t).toBeLessThanOrEqual(entry.t);
  expect(entry.conditions.readings[0].observed.v).toEqual(expect.any(Number));
});

test('captures current conditions through one log action with all fields optional', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('slider').waitFor();
  const action = page.getByRole('button', { name: 'Add log entry', exact: true });
  await expect(action).toHaveCount(1);
  const start = Date.now();
  await action.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Flooding extent')).toBeHidden();
  const created = page.waitForResponse(
    r => r.url().endsWith('/api/reports') && r.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Save entry' }).click();
  expect((await created).status()).toBe(201);
  const card = page.getByRole('article');
  await expect(card).toContainText('Reference gauge');
  await page.reload();
  await expect(card).toContainText('Observed');
  const load = async () => (await (await page.request.get('/api/history')).json()).history.reports;
  const [entry] = await load();
  expect(entry.degree).toBe('unspecified');
  expect(entry.t).toBeGreaterThanOrEqual(start);
  expect(entry.conditions.readings).toHaveLength(3);
  await card.getByRole('button', { name: 'Edit' }).click();
  await dialog.getByLabel('Notes').fill('Water near the fence');
  await dialog.getByRole('button', { name: 'Save entry' }).click();
  await expect(card).toContainText('Water near the fence');
  const [edited] = await load();
  expect(edited.conditions).toEqual(entry.conditions);
  expect(edited.t).toBe(entry.t);
});

test('saves a real browser submission through a proxy that rewrites Host', async ({ page }) => {
  const form = await openLog(page);
  await form.getByText('Time and site conditions').click();
  await form.getByLabel('Flooding extent').selectOption('dry');
  await form.getByLabel('Notes').fill('Dry at high tide');
  const saved = page.waitForResponse(
    response => response.url().endsWith('/api/reports') && response.request().method() === 'POST',
  );
  await form.getByRole('button', { name: 'Save entry' }).click();
  const response = await saved;
  expect(response.status(), await response.text()).toBe(201);
  await expect(page.getByText('Dry at high tide')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Dry at high tide')).toBeVisible();
});

test('validates wet timings, uploads and removes a photo, edits, and exports CSV', async ({
  page,
}) => {
  const form = await openLog(page);
  await form.getByText('Time and site conditions').click();
  await form.getByLabel('Observation time').fill('2024-11-03T01:30');
  await expect(form.getByLabel('Observation time daylight saving occurrence')).toHaveCount(1);
  await form
    .getByLabel('Observation time daylight saving occurrence')
    .selectOption(String(Date.parse('2024-11-03T06:30Z')));
  await form.getByLabel('Flooding extent').selectOption('partial');
  await form.getByText('Optional depth and timing').click();
  await form.getByLabel('Approximate depth (inches)').fill('2.5');
  await form.getByLabel('Water first reached the site').fill('2024-11-03T02:40');
  await form.getByLabel('Water reached its peak').fill('2024-11-03T02:20');
  await form.getByLabel('Site became dry').fill('2024-11-03T05:20');
  await form.getByRole('button', { name: 'Save entry' }).click();
  await expect(form.getByRole('alert')).toContainText('order of the flood times');
  await form.getByLabel('Water first reached the site').fill('2024-11-03T02:00');
  await form.getByLabel('Notes').fill('=QA report with photo');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const canvasContext = canvas.getContext('2d')!;
    canvasContext.fillStyle = 'teal';
    canvasContext.fillRect(0, 0, 4, 4);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await form
    .getByLabel('Photograph')
    .setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await form.getByRole('button', { name: 'Save entry' }).click();
  const card = page.getByRole('article');
  await expect(card).toContainText('2.5 in deep');
  await expect(card).toContainText('Duration 3h 20m');
  const photo = card.getByRole('img', { name: 'Water log observation' });
  await expect(photo).toBeVisible();
  await expect
    .poll(() => photo.evaluate(image => (image as HTMLImageElement).naturalWidth))
    .toBe(4);
  const exportWait = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Export Water Log' }).click();
  const csv = await exportWait;
  expect(csv.suggestedFilename()).toBe('tide-monitor-local-TST01-reports.csv');
  const contents = await readFile(await csv.path(), 'utf8');
  expect(contents).toContain('2024-11-03T06:30:00.000Z');
  expect(contents).toContain("'=QA report with photo");

  await card.getByRole('button', { name: 'Edit' }).click();
  await expect(form.getByLabel('Observation time daylight saving occurrence')).toHaveValue(
    String(Date.parse('2024-11-03T06:30Z')),
  );
  await form.getByText('Time and site conditions').click();
  await form.getByLabel('Remove current photograph').check();
  await form.getByLabel('Flooding extent').selectOption('dry');
  await expect(form.getByLabel('Approximate depth (inches)')).toHaveCount(0);
  await form.getByLabel('Notes').fill('Updated as a dry observation');
  await form.getByRole('button', { name: 'Save entry' }).click();
  await expect(card).toContainText('Updated as a dry observation');
  await expect(card.getByRole('img')).toHaveCount(0);
  await expect(card).not.toContainText('2.5 in deep');
});

test('keeps another account from accessing private observations and photos', async ({
  page,
  playwright,
  baseURL,
}) => {
  await openLog(page);
  const owner = page.request;
  const report = {
    site: 'local-TST01',
    t: Date.now() - 60_000,
    degree: 'partial',
    depth: 2,
    onset: null,
    peak: null,
    dry: null,
    notes: 'Private observation',
    photo: '/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==',
  };
  const response = await owner.post('/api/reports', { data: report });
  expect(response.status()).toBe(201);
  const { id } = await response.json();
  const photoPath = `/api/reports/${id}/photo`;
  expect((await owner.get(photoPath)).headers()['content-type']).toBe('image/jpeg');
  const guest = await playwright.request.newContext({
    baseURL,
    httpCredentials: { username: 'qa-guest', password: 'tide-monitor-test-guest', send: 'always' },
  });
  try {
    expect(await guest.get('/api/site').then(r => r.json())).toBeNull();
    expect((await guest.put('/api/site', { data: { id: report.site } })).ok()).toBeTruthy();
    expect((await guest.get(photoPath)).status()).toBe(404);
    expect((await guest.put(`/api/reports/${id}`, { data: report })).status()).toBe(404);
    expect(
      (await guest.get('/api/history').then(response => response.json())).history.reports,
    ).toEqual([]);
    expect(await guest.get('/api/export/reports').then(response => response.text())).not.toContain(
      'Private observation',
    );
    expect((await fetch(new URL('/api/history', baseURL))).status).toBe(401);
  } finally {
    await guest.dispose();
  }
});

test('opens a chart snapshot at its logged time with the selected gauge, notes, and photo', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  const slider = page.getByRole('slider');
  await slider.waitFor();
  await expect(page.getByText('Live updates', { exact: true })).toBeAttached();
  const t = Date.now() - 2 * 3_600_000;
  const photo = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  const entry = {
    site: 'local-TST01',
    t,
    degree: 'partial',
    depth: 2,
    notes: 'Water at the second step',
    photo,
  };
  expect((await page.request.post('/api/reports', { data: entry })).status()).toBe(201);
  const point = page.getByRole('button', { name: /^Water Log entry ·/ });
  const tooltip = page.getByRole('tooltip');
  if (isMobile) await point.tap();
  else await point.hover();
  await expect(slider).toHaveAttribute('aria-valuenow', String(t));
  const observed = await page
    .getByRole('group', { name: 'Chart readout' })
    .locator('.chart-value')
    .filter({ hasText: 'Observed' })
    .locator('b')
    .innerText();
  await expect(tooltip).toContainText(`Observed ${observed} MHHW`);
  await expect(tooltip).toContainText('Partly covered');
  await expect(tooltip).toContainText('Water at the second step');
  await expect
    .poll(() => tooltip.getByRole('img').evaluate(img => (img as HTMLImageElement).naturalWidth))
    .toBe(8);
  if (!isMobile) await tooltip.hover();
  await expect(tooltip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tooltip).toBeHidden();

  await page.getByRole('button', { name: 'Reference gauge' }).click();
  await point.focus();
  await expect(tooltip).toContainText('ft NAVD88');
  await expect(tooltip).toContainText('Predicted tide');
  await expect(tooltip).not.toContainText('ft MHHW');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await point.click();
  await expect(tooltip).toContainText('Water at the second step');
  const bounds = await tooltip.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
});

test('keeps overlapping entries accessible and uses time-only markers for missing readings', async ({
  page,
}) => {
  const t = Date.now() - 20 * 3_600_000;
  await page.route('**/api/history', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.history.monthly = [];
    data.history.reports = ['First visit', 'Second visit'].map((notes, i) => ({
      id: String(i),
      t,
      degree: 'unspecified',
      notes,
      photo: false,
      depth: null,
      onset: null,
      peak: null,
      dry: null,
      conditions: { readings: [] },
      gauge: { t, v: 9 },
    }));
    await route.fulfill({ response, json: data });
  });
  await page.goto('/');
  const group = page.getByRole('button', { name: '2 Water Log entries' });
  await group.focus();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toContainText('First visit');
  await expect(tooltip).toContainText('Second visit');
  await expect(tooltip).toContainText('No observed gauge reading');
  await expect(tooltip).not.toContainText('9.00');
  await page.getByRole('button', { name: '24h', exact: true }).click();
  await expect(group).toHaveCount(0);
  await expect(tooltip).toHaveCount(0);
  await page.getByRole('button', { name: 'Reference gauge' }).click();
  await page.getByRole('button', { name: '1y', exact: true }).click();
  await group.click();
  await expect(tooltip).toContainText('First visit');
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await page.getByRole('button', { name: 'Reference gauge' }).click();
  await group.click();
  await expect(tooltip).toContainText('Second visit');
});

test('plots the captured gauge sample on the observed one-year trace and keeps the entry time in the tooltip', async ({
  page,
  request,
}) => {
  const { local, site } = await (await request.get('/api/dashboard')).json();
  const reading = local.levels.mouth.at(-17);
  const t = reading.t + 60000;
  expect(
    (
      await request.post('/api/reports', {
        data: { site: site.id, t, degree: 'dry', notes: 'Annual chart visit' },
      })
    ).status(),
  ).toBe(201);
  await page.goto('/');
  await page.getByRole('button', { name: '1y', exact: true }).click();
  await expect(
    page.getByRole('img', { name: /Creek entrance observed and archived water levels/ }),
  ).toBeVisible();
  await expect(page.getByText(/Retained gauge readings from .* through /)).toBeVisible();
  const series = await (
    await request.get('/api/year-observations', {
      params: { site: site.id, gauge: 'mouth', revision: site.sourceRevision },
    })
  ).json();
  expect(series.points).toContainEqual(expect.objectContaining(reading));
  const marker = page.getByRole('button', { name: /Water Log entry ·/ });
  await marker.focus();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toContainText('Annual chart visit');
  await expect(tooltip.locator('time')).toHaveAttribute('datetime', new Date(t).toISOString());
  await expect(tooltip).toContainText('Observed ' + reading.v.toFixed(2) + ' ft');
  await page.getByRole('button', { name: '48h', exact: true }).click();
  await expect(page.getByRole('slider')).toBeVisible();
});

test('matches an earlier flood peak and rejects CSV exports for an outdated station revision', async ({
  request,
}) => {
  const { local, site } = await (await request.get('/api/dashboard')).json();
  const reading = local.levels.mouth.find((row: { t: number }) => row.t < local.now - 86_400_000);
  expect(reading).toBeDefined();
  const response = await request.post('/api/reports', {
    data: { site: site.id, t: local.now, degree: 'partial', peak: reading.t },
  });
  expect(response.status()).toBe(201);
  const { history } = await (await request.get('/api/history')).json();
  expect(history.reports[0].gauge).toEqual(reading);
  const exportParams = { site: site.id, product: site.product, revision: site.sourceRevision };
  const exported = await request.get('/api/export/reports', { params: exportParams });
  expect(exported.status()).toBe(200);
  expect(await exported.text()).toContain(new Date(reading.t).toISOString());
  expect(
    (
      await request.get('/api/export/reports', {
        params: { ...exportParams, revision: 'outdated' },
      })
    ).status(),
  ).toBe(409);
});
