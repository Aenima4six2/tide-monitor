import type { Point } from '../../shared/water.ts';

const agent = process.env.NWS_USER_AGENT || 'TideMonitor/0.1';

export async function json<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { 'User-Agent': agent, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export function numeric(value: unknown, lowerBound = -900): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null;
  const result = Number(value);
  return Number.isFinite(result) && result > lowerBound ? result : null;
}

export function series<T>(
  rows: T[],
  time: (row: T) => number,
  value: (row: T) => unknown,
): Point[] {
  const points = new Map<number, Point>();
  for (const row of rows) {
    const t = time(row);
    const v = numeric(value(row));
    if (Number.isFinite(t) && v !== null) points.set(t, { t, v });
  }
  return [...points.values()].sort((a, b) => a.t - b.t);
}

export const utc = (t: string) => Date.parse(t.replace(' ', 'T') + 'Z');
export const dateUTC = (t: number) => new Date(t).toISOString().slice(0, 10);
