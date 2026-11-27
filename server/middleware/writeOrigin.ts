import type { Request, Response, NextFunction } from 'express';

const publicOrigin = process.env.APP_PUBLIC_ORIGIN
  ? new URL(process.env.APP_PUBLIC_ORIGIN).origin
  : undefined;
function allowsWriteOrigin(req: Request) {
  const site = req.get('Sec-Fetch-Site');
  if (site === 'same-site' || site === 'cross-site') return false;
  const origin = req.get('Origin');
  if (origin === undefined) return true;
  if (!URL.canParse(origin)) return false;
  const url = new URL(origin);
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) return false;
  // The browser evaluates the public URL before the proxy can rewrite Host.
  return site === 'same-origin' || origin === publicOrigin || url.host === req.get('Host');
}
export function checkWriteOrigin(req: Request, res: Response, next: NextFunction) {
  if (['POST', 'PUT'].includes(req.method)) {
    if (!allowsWriteOrigin(req)) {
      res.status(403).json({ error: 'Use the app to save your changes.' });
      return;
    }
    if (!req.is('application/json')) {
      res.status(415).json({ error: 'Expected JSON.' });
      return;
    }
  }
  next();
}
