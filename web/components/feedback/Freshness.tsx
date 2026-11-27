import type { Feed } from '../../../shared/water.ts';

export function Freshness({ feed }: { feed?: Feed }) {
  return (
    <span className={`freshness ${feed?.state ?? 'unavailable'}`}>
      <i />
      {feed?.state === 'current'
        ? 'Reporting'
        : feed?.state === 'stale'
          ? 'Delayed'
          : 'Unavailable'}
    </span>
  );
}
