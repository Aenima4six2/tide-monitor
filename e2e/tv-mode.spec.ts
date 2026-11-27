import { test, expect } from './support/test.ts';

test('expands the active tab and preserves its controls when leaving TV mode', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/#history');
  const enter = page.getByRole('button', { name: 'TV mode', exact: true });
  const exit = page.getByRole('button', { name: 'Exit TV mode' });
  const view = page.getByRole('combobox', { name: 'TV view' });
  const annual = page.getByRole('button', { name: 'Annual' });
  await annual.click();
  await enter.click();
  await expect(page).toHaveURL(/#tv\/history$/);
  await expect(view).toHaveValue('history');
  await expect(annual).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Reference gauge' })).toBeVisible();
  await exit.click();
  await expect(page).toHaveURL(/#history$/);
  await expect(annual).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('link', { name: 'Spacial View' }).click();
  await page.getByRole('button', { name: 'Back one hour' }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const clock = page.getByRole('slider', { name: 'Scene time' });
  const pausedTime = await clock.inputValue();
  await enter.click();
  await expect(view).toHaveValue('spacial');
  await expect(clock).toHaveValue(pausedTime);
  await expect(page.getByRole('button', { name: 'Reset zoom' })).toHaveText('125%');
  if (await page.evaluate(() => !!document.fullscreenElement)) {
    await page.evaluate(() => document.exitFullscreen());
  } else {
    await exit.click();
  }
  await expect(page).toHaveURL(/#spacial$/);
  await expect(clock).toHaveValue(pausedTime);
  await expect(page.getByRole('button', { name: 'Reset zoom' })).toHaveText('125%');
});

test('opens a TV link, switches sections, and saves a log entry in the TV layout', async ({
  page,
}) => {
  await page.goto('/#tv/spacial');
  const view = page.getByRole('combobox', { name: 'TV view' });
  await expect(page.getByRole('img', { name: /Interactive 3D Earth/ })).toBeVisible();
  await view.selectOption('history');
  await expect(page.getByRole('heading', { name: 'Recorded flooding' })).toBeVisible();
  await view.selectOption('overview');
  await expect(page).toHaveURL(/#tv$/);
  await view.selectOption('water-log');
  await expect(page).toHaveURL(/#tv\/water-log$/);
  await page.getByRole('button', { name: 'Add log entry' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Notes').fill('Reading from the dock');
  await dialog.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.getByRole('article')).toContainText('Reading from the dock');
  await expect(view).toHaveValue('water-log');
  await page.getByRole('button', { name: 'Exit TV mode' }).click();
  await expect(page).toHaveURL(/#water-log$/);
  await page.getByRole('button', { name: 'TV mode', exact: true }).click();
  await expect(page.getByRole('article')).toContainText('Reading from the dock');
  await expect(view).toHaveValue('water-log');
});

test('fits each large-screen layout and exits a direct presentation with Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/#tv/history');
  const view = page.getByRole('combobox', { name: 'TV view' });
  await expect(page.locator('.history-layout canvas')).toBeVisible();
  const chart = (await page.locator('.history-layout > .panel').boundingBox())!;
  const summary = (await page.locator('.history-details').boundingBox())!;
  expect(summary.x).toBeGreaterThan(chart.x + chart.width);
  await view.selectOption('spacial');
  const globe = page.locator('.orbital-stage');
  await expect(globe).toBeVisible();
  const scene = (await globe.boundingBox())!;
  const details = (await page.locator('.orbit-details').boundingBox())!;
  expect(details.x).toBeGreaterThanOrEqual(scene.x + scene.width - 1);
  await view.selectOption('water-log');
  await expect(page.getByRole('heading', { name: 'No entries yet' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(722);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/#water-log$/);
  await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();
});
