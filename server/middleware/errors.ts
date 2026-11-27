import type { Request, Response, NextFunction } from 'express';

export function handleError(
  error: Error & { status?: number },
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (!error.status || error.status >= 500) console.error(error.message);
  res.status(error.status ?? 500).json({
    error:
      error.status === 413 ? 'The photograph is too large.' : 'The request could not be completed.',
  });
}
