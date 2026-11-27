import type { Request, Response, NextFunction } from 'express';
import { authenticate, authEnabled } from '../accounts.ts';
import type { Account } from '../accounts.ts';
import { allowedHostnames } from './host.ts';

const allowsHost = allowedHostnames(
  [process.env.HOST ?? '', process.env.TIDE_MONITOR_BIND ?? ''],
  process.env.APP_PUBLIC_ORIGIN,
);

export function requireAccount(req: Request, res: Response, next: NextFunction) {
  if (!authEnabled && !allowsHost(req.get('Host'))) {
    res.status(421).send('Use the configured Tide Monitor address.');
    return;
  }
  const account = authenticate(req.get('Authorization') ?? '');
  if (!account) {
    res
      .set('WWW-Authenticate', 'Basic realm="Tide Monitor", charset="UTF-8"')
      .status(401)
      .send('Sign in to Tide Monitor');
    return;
  }
  res.locals.account = account;
  res.set('Cache-Control', 'private, no-store');
  next();
}
export const accountOf = (res: Response) => res.locals.account as Account;
