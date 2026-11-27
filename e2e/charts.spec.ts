import { test, expect } from './support/test.ts';

test('scrubs a single timestamp across all visible chart series', async ({ page, isMobile }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Reference gauge' }).click();
  const cursor = page.getByRole('slider', { name: 'Inspect water levels by time' });
  const readout = page.getByRole('group', { name: 'Chart readout' });
  await expect(cursor).toHaveAttribute('aria-valuetext', /^Now\./);
  const box = (await cursor.boundingBox())!;
  const pick = { x: Math.round(box.width * 0.26), y: Math.round(box.height / 2) };
  if (isMobile) await cursor.tap({ position: pick });
  else await cursor.hover({ position: pick });
  await expect(cursor).toHaveAttribute(
    'aria-valuetext',
    /ago\..*Observed \d.+ feet NAVD88.*NOAA astronomical tide [-\d].+ feet NAVD88/,
  );
  await expect(readout.locator('.chart-value')).toHaveCount(3);
  const hasGuide = await page.locator('.level-panel canvas').evaluate((element, fraction) => {
    const canvas = element as HTMLCanvasElement;
    const context = canvas.getContext('2d')!;
    const x = Math.floor(canvas.width * fraction);
    const pixels = context.getImageData(x - 4, 0, 9, canvas.height).data;
    let rows = 0;
    for (let y = 0; y < canvas.height; y++) {
      const i = y * 9 * 4;
      for (let p = i; p < i + 36; p += 4) {
        if (
          Math.abs(pixels[p] - 221) < 8 &&
          Math.abs(pixels[p + 1] - 233) < 8 &&
          Math.abs(pixels[p + 2] - 241) < 8 &&
          pixels[p + 3] > 80
        ) {
          rows++;
          break;
        }
      }
    }
    return rows > canvas.height * 0.19;
  }, pick.x / box.width);
  expect(hasGuide).toBe(true);
  await page.getByRole('button', { name: 'Jump to now' }).click();
  await expect(cursor).toHaveAttribute('aria-valuetext', /^Now\./);
  await cursor.press('ArrowRight');
  await expect(cursor).toHaveAttribute('aria-valuetext', /^In 30m\..*Observed unavailable/);
  await cursor.press('Escape');
  await expect(cursor).toHaveAttribute('aria-valuetext', /^Now\./);
});
