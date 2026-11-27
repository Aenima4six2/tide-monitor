import { localKey } from '../stations/local-profile.ts';
import type { LogConditions } from '../../shared/reports.ts';
import type { Site } from '../../shared/stations.ts';
import type { Weather, Point } from '../../shared/water.ts';
import { cached } from '../storage/cache.ts';
import { levels } from '../storage/levels.ts';
import { levelKey } from './station.ts';

export function captureConditions(site: Site, t: number): LogConditions {
  const gauges =
    site.product === 'local'
      ? Object.entries(site.gauges).map(([key, s]) => ({
          key: localKey(key),
          station: s.label,
          source: s.detail,
          datum: s.datum,
          predictions: key === 'reference' ? localKey('referenceTide') : null,
        }))
      : [
          {
            key: levelKey(site),
            station: site.name,
            source: site.agency + ' · ' + site.stationId,
            datum: site.datum,
            predictions: site.product === 'noaa' ? levelKey(site) + '/astronomical' : null,
          },
        ];
  const readings = gauges.map(({ key, predictions, ...gauge }) => ({
    ...gauge,
    observed: levels(key, t - 60 * 60_000, t).at(-1) ?? null,
    predicted: predictions
      ? (cached<Point[]>(predictions)
          ?.value.filter(point => point.t <= t && point.t > t - 6 * 60_000)
          .at(-1) ?? null)
      : null,
  }));
  const weather = site.product === 'local' ? cached<Weather>(localKey('weather'))?.value : null;
  const flow = site.product === 'local' ? cached<Point>(localKey('flow'))?.value : null;
  return {
    readings,
    weather: weather && weather.t <= t && t - weather.t <= 2 * 3_600_000 ? weather : null,
    flow: flow && flow.t <= t && t - flow.t <= 3 * 86_400_000 ? flow : null,
  };
}
