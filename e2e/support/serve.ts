import { createServer, request } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { stubFeeds } from './feed-fixtures.ts';

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return (server.address() as AddressInfo).port;
}

const reservation = createServer();
const upstream = await listen(reservation);
await new Promise<void>(resolve => reservation.close(() => resolve()));
const proxy = createServer((incoming, outgoing) => {
  const requestToApp = request(
    {
      hostname: '127.0.0.1',
      port: upstream,
      path: incoming.url,
      method: incoming.method,
      headers: { ...incoming.headers, host: `127.0.0.1:${upstream}` },
    },
    result => {
      outgoing.writeHead(result.statusCode ?? 502, result.headers);
      result.pipe(outgoing);
    },
  );
  requestToApp.on('error', () => {
    outgoing.writeHead(502);
    outgoing.end();
  });
  incoming.pipe(requestToApp);
});
const port = await listen(proxy);
process.env.APP_USER = 'qa-owner';
process.env.APP_PASSWORD = 'tide-monitor-test-owner';
process.env.APP_ACCOUNTS_JSON = JSON.stringify({
  'qa-guest': { password: 'tide-monitor-test-guest' },
});
process.env.APP_PUBLIC_ORIGIN = 'https://tide.qa.example';
process.env.DISCORD_WEBHOOK_URL = '';
process.env.HOST = '127.0.0.1';
process.env.PORT = String(upstream);
if (process.env.QA_LIVE !== '1') {
  stubFeeds();
  process.env.LOCAL_STATIONS_JSON =
    process.env.QA_CONFIGURED === '1'
      ? JSON.stringify({
          name: 'Test estuary',
          region: 'Test region',
          latitude: 40,
          longitude: -74,
          stage: 'TST01',
          usgs: '00000001',
          reference: '0000001',
          tides: '0000002',
          weather: 'KTST',
        })
      : '';
}
await import('../../server/index.ts');
const publicUrl = `http://127.0.0.1:${port}`;
for (let attempt = 0; attempt < 50; attempt++) {
  try {
    if ((await fetch(publicUrl + '/api/health')).ok) break;
  } catch {
    // The API may still be opening the database.
  }
  if (attempt === 49) throw new Error('QA server failed to start');
  await setTimeout(100);
}
if (process.env.QA_CONFIGURED === '1') {
  const id = process.env.QA_LIVE === '1' ? 'noaa-9447130' : 'local-TST01';
  const response = await fetch(publicUrl + '/api/site', {
    method: 'PUT',
    headers: {
      Authorization: 'Basic ' + Buffer.from('qa-owner:tide-monitor-test-owner').toString('base64'),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ id }),
  });
  if (!response.ok) throw new Error('Could not configure QA station.');
}
console.log('QA_READY ' + publicUrl);
