import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { subscribe } from './events.ts';
import { requireAccount, accountOf } from './middleware/account.ts';
import { checkWriteOrigin } from './middleware/writeOrigin.ts';
import { requireSite } from './middleware/selectedSite.ts';
import { handleError } from './middleware/errors.ts';
import { stationsRouter } from './routers/stations.ts';
import { monitoringRouter } from './routers/monitoring.ts';
import { reportsRouter } from './routers/reports.ts';
import { settingsRouter } from './routers/settings.ts';
import { exportsRouter } from './routers/exports.ts';

export const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  });
  next();
});
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use(requireAccount);
app.use('/api', checkWriteOrigin);
app.use('/api', express.json({ limit: '8mb' }));
app.get('/api/events', (_req, res) => subscribe(accountOf(res).id, res));
app.use('/api', stationsRouter);
app.use('/api', requireSite);
app.use('/api', monitoringRouter, reportsRouter, settingsRouter, exportsRouter);
app.use('/api', (_req, res) => res.sendStatus(404));
const dist = resolve('dist');
const assets = resolve(dist, 'assets');
app.use(
  express.static(dist, {
    setHeaders(res, path) {
      if (dirname(path) === assets && /-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/.test(path))
        res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    },
  }),
);
app.use('/assets', (_req, res) => res.sendStatus(404));
app.get('/{*path}', (_req, res) => {
  if (existsSync(resolve(dist, 'index.html'))) res.sendFile(resolve(dist, 'index.html'));
  else res.status(503).send('Run npm run build or use the Vite development server.');
});
app.use(handleError);
