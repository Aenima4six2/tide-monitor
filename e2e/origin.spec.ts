import { test, expect } from './support/test.ts';

test('allows a configured public origin and rejects other origins and non-JSON writes', async ({
  request,
  baseURL,
}) => {
  const report = {
    site: 'local-TST01',
    t: Date.now() - 60_000,
    degree: 'dry',
    depth: null,
    onset: null,
    peak: null,
    dry: null,
    notes: 'QA write',
  };
  const cases: Record<string, string>[] = [
    { origin: 'null' },
    { origin: 'https://other.example', 'X-Forwarded-Host': 'other.example' },
    { origin: baseURL! },
    { origin: baseURL!, 'Sec-Fetch-Site': 'same-site' },
    { origin: baseURL!, 'Sec-Fetch-Site': 'cross-site' },
  ];
  for (const headers of cases) {
    expect((await request.post('/api/reports', { headers, data: report })).status()).toBe(403);
  }
  const allowedOrigin = 'https://tide.qa.example';
  expect(
    (
      await request.post('/api/reports', {
        headers: { origin: allowedOrigin, 'Content-Type': 'text/plain' },
        data: JSON.stringify(report),
      })
    ).status(),
  ).toBe(415);
  expect(
    (
      await request.post('/api/reports', { headers: { origin: allowedOrigin }, data: report })
    ).status(),
  ).toBe(201);
  expect(
    (await request.post('/api/reports', { data: { ...report, site: 'noaa-9447130' } })).status(),
  ).toBe(409);
  const history = await request.get('/api/history').then(response => response.json());
  expect(history.history.reports).toHaveLength(1);
});
