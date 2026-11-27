import { test, expect } from './support/test.ts';

test('settings remains usable during a dashboard outage', async ({ page, request }) => {
  const current = await (await request.get('/api/settings')).json();
  const initial = await request.put('/api/settings', {
    data: { ...current.config, site: 'local-TST01', alertMode: 'custom', threshold: 1.29 },
  });
  expect(initial.ok()).toBe(true);
  await page.route('**/api/dashboard', route =>
    route.fulfill({ status: 503, json: { error: 'QA feed temporarily unavailable' } }),
  );
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard unavailable' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog.getByLabel(/Site reference/)).toHaveValue('1.29');
  await dialog.getByLabel(/Site reference/).fill('1.41');
  await dialog.getByRole('button', { name: 'Save settings' }).click();
  await expect(dialog).toBeHidden();
  expect((await (await request.get('/api/settings')).json()).config.threshold).toBe(1.41);
});

test('updates a second view via SSE and keeps webhook credentials out of responses', async ({
  page,
}) => {
  await page.goto('/#water-log');
  await expect(page.getByRole('heading', { name: 'No entries yet' })).toBeVisible();
  await expect(page.locator('.live-indicator')).toHaveText('Live updates');
  const stored = await page.request.post('/api/reports', {
    data: {
      site: 'local-TST01',
      t: Date.now() - 60_000,
      degree: 'dry',
      depth: null,
      onset: null,
      peak: null,
      dry: null,
      notes: 'Arrived through SSE',
    },
  });
  expect(stored.status()).toBe(201);
  await expect(page.getByText('Arrived through SSE')).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const field = dialog.getByLabel('Discord channel webhook URL');
  await field.fill('https://example.test/invalid');
  await dialog.getByRole('button', { name: 'Save settings' }).click();
  await expect(dialog.getByRole('alert')).toContainText('incoming webhook URL');
  await field.fill('https://discord.com/api/webhooks/12345/isolated-qa-secret');
  await dialog.getByRole('button', { name: 'Save settings' }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(async () => {
      const response = await page.request.get('/api/history');
      const body = await response.text();
      return body.includes('isolated-qa-secret')
        ? 'leaked'
        : JSON.parse(body).history.discordConfigured;
    })
    .toBe(true);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(dialog.getByText('Webhook configured', { exact: true })).toBeVisible();
  await expect(field).toHaveValue(/discord\.com\/api\/webhooks\/12345\/isolated-qa-secret/);
  await expect(field).toHaveAttribute('type', 'text');
  await dialog.getByLabel('Disconnect Discord webhook').check();
  await dialog.getByRole('button', { name: 'Save settings' }).click();
  await expect
    .poll(
      async () =>
        (await page.request.get('/api/history').then(response => response.json())).history
          .discordConfigured,
    )
    .toBe(false);
});
