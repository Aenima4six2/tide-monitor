import { test, expect } from './support/test.ts';

test('shows section explanations and readable advisories inside the dashboard', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'About Water levels' }).click();
  await expect(
    page.getByText('Move along the chart to compare all visible series', { exact: false }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Close explanation' }).click();
  await expect(
    page.getByText('Move along the chart to compare all visible series', { exact: false }),
  ).toBeHidden();
  await page.getByRole('button', { name: 'View advisory', exact: true }).click();
  const notice = page.getByRole('dialog', { name: 'Coastal Flood Advisory' });
  await expect(notice).toContainText('Elevated water expected');
  await expect(notice).toContainText('Low-lying streets may flood');
  await expect(page).not.toHaveURL(/api\.weather\.gov/);
  await notice.getByRole('button', { name: 'Cancel' }).click();
  await expect(notice).toBeHidden();
  await page.getByRole('button', { name: 'View advisory' }).click();
  await notice.getByRole('button', { name: 'Clear advisory' }).click();
  await expect(page.getByRole('region', { name: 'Weather advisory' })).toBeHidden();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Water levels', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'View advisory' })).toHaveCount(0);
});
