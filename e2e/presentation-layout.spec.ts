import { test, expect } from './support/test.ts';

test('fits the 16:9 presentation and keeps the regular outlook aligned', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const plot = page.locator('.level-panel');
  const outlook = page.locator('.outlook');
  const tides = page.locator('.tide-panel');
  await expect(tides).toBeVisible();
  const regular = (await plot.boundingBox())!;
  const regularOutlook = (await outlook.boundingBox())!;
  const regularTides = (await tides.boundingBox())!;
  expect(regularTides.y - (regularOutlook.y + regularOutlook.height)).toBeLessThanOrEqual(18);
  expect(
    Math.abs(regular.y + regular.height - (regularTides.y + regularTides.height)),
  ).toBeLessThan(2);

  await page.getByRole('button', { name: 'TV mode', exact: true }).click();
  await expect(page).toHaveURL(/#tv$/);
  await expect(page.getByRole('button', { name: 'Exit TV mode' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toHaveCount(0);
  const observationPlot = (await plot.boundingBox())!;
  const upcoming = (await tides.boundingBox())!;
  expect(upcoming.x).toBeGreaterThan(observationPlot.x + observationPlot.width);
  expect(upcoming.y + upcoming.height).toBeLessThanOrEqual(
    await page.evaluate(() => innerHeight + 2),
  );
  expect((await page.locator('.level-panel .plot').boundingBox())!.height).toBeGreaterThan(170);
  const lastTide = (await tides.locator('.tide-row:visible').last().boundingBox())!;
  expect(lastTide.y + lastTide.height).toBeLessThan(upcoming.y + upcoming.height);
  await outlook.getByText('Water level change since yesterday', { exact: true }).click();
  await expect(outlook.getByText('Recent NWS weather statements', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Exit TV mode' }).click();
  await expect(page).toHaveURL(/#overview$/);
});
