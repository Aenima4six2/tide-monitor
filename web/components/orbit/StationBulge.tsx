import { memo, useMemo } from 'react';
import { stationTide, tideFieldAt, tideProfile } from '../../calculations/orbit.ts';
import type { Sky, TideSource } from '../../calculations/orbit.ts';
import type { Site } from '../../../shared/stations.ts';

export const StationBulge = memo(function StationBulge({
  sky,
  t,
  site,
  source,
}: {
  sky: Sky;
  t: number;
  site: Site;
  source: TideSource;
}) {
  const profile = tideProfile(sky, site, source);
  const at = profile[(profile.length - 1) / 2];
  const [before, after] = useMemo(
    () =>
      [-1, 1].map(sign => stationTide(tideFieldAt(new Date(t + sign * 5 * 60000)), site, source)),
    [t, site, source],
  );
  const motion =
    at.level >= Math.max(before, after)
      ? 'near a crest'
      : at.level <= Math.min(before, after)
        ? 'near a trough'
        : after > before
          ? 'rising'
          : 'falling';
  const status = (at.level >= 0 ? 'Above mean' : 'Below mean') + ' · ' + motion;
  const baseline = 46;
  const y = (level: number) => baseline - level * 20;
  const curve = profile
    .map(
      ({ angle, level }) => `${(100 + (92 * angle) / Math.PI).toFixed(2)},${y(level).toFixed(2)}`,
    )
    .join(' ');
  return (
    <figure className="station-bulge latitude-profile">
      <figcaption>
        <b>Bulge at station</b>
        <strong>{status}</strong>
      </figcaption>
      <svg
        viewBox="0 0 200 82"
        role="img"
        aria-label={'Equilibrium tide around your latitude, with the station at center. ' + status}
      >
        <defs>
          <linearGradient
            id="latitude-fill"
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1="0"
            x2="0"
            y2="82"
          >
            <stop offset={baseline / 82} stopColor="#4dedbe" />
            <stop offset={baseline / 82} stopColor="#4684f0" />
          </linearGradient>
        </defs>
        <polygon
          points={`8,${baseline} ${curve} 192,${baseline}`}
          fill="url(#latitude-fill)"
          opacity=".45"
        />
        <path d={`M8 ${baseline}H192 M100 6V66`} stroke="#859da8" strokeDasharray="2 4" />
        <polyline points={curve} fill="none" stroke="#c0dfdf" strokeWidth="1.8" />
        <circle cx="100" cy={y(at.level)} r="3.8" fill="#fff" stroke="#174941" strokeWidth="1.5" />
        <g fill="#c3d5dd" fontSize="10">
          <text x="8" y="79">
            180° W
          </text>
          <text x="100" y="79" textAnchor="middle">
            Station
          </text>
          <text x="192" y="79" textAnchor="end">
            180° E
          </text>
        </g>
      </svg>
    </figure>
  );
});
