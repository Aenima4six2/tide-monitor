import { DAY } from '../../shared/time.ts';
import type { Point } from '../../shared/water.ts';
import type { Report } from '../../shared/reports.ts';

export function historyRange(means: Point[], reports: Report[], group: 'month' | 'year') {
  if (!means.length && !reports.length) return null;
  const first = Math.min(means[0]?.t ?? Infinity, reports.at(-1)?.t ?? Infinity);
  const lastMean = means.at(-1)?.t ?? -Infinity;
  return {
    start: first - DAY,
    end: Math.max(lastMean + (group === 'year' ? 30 : 5) * DAY, reports[0]?.t ?? -Infinity),
  };
}
