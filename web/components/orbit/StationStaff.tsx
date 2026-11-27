import { feet } from '../../formatting/measurements.ts';
import { staffFraction } from '../../calculations/orbit.ts';
import type { StationLevels } from '../../calculations/orbit.ts';

export function StationStaff({
  levels,
  label,
  reference,
  datum,
}: {
  levels: StationLevels;
  label: string;
  reference: string;
  datum: string;
}) {
  const { level, high } = levels;
  const y = (ft: number) => 124 - 116 * staffFraction(ft);
  return (
    <figure className="station-bulge station-level-gauge">
      <svg
        viewBox="0 0 98 132"
        role="img"
        aria-label={`Water level in feet, ${datum}. ${label}${level === null ? '' : ' ' + feet(level) + ' ft'}`}
      >
        <rect x="27" y="8" width="64" height="116" rx="4" fill="#0b1f30" />
        {level !== null && (
          <rect x="28" y={y(level)} width="62" height={124 - y(level)} fill="#236e70" />
        )}
        {[-5, -2, 0, 2, 5].map(tick => (
          <g key={tick}>
            <line
              x1="24"
              x2="91"
              y1={y(tick)}
              y2={y(tick)}
              stroke={tick === 0 ? '#94aeb9' : '#3e5866'}
              strokeDasharray={tick === 0 ? '2 3' : undefined}
            />
            <text x="19" y={y(tick)} dy=".32em" textAnchor="end" fill="#b4c8d2" fontSize="10">
              {tick}
            </text>
          </g>
        ))}
        {level !== null && (
          <line
            className="station-waterline"
            x1="27"
            x2="91"
            y1={y(level)}
            y2={y(level)}
            stroke="#83f4d3"
            strokeWidth="2.5"
          />
        )}
        {high !== null && (
          <line
            className="day-high-line"
            x1="27"
            x2="91"
            y1={y(high)}
            y2={y(high)}
            stroke="#ffcc84"
            strokeWidth="2"
            strokeDasharray="4 3"
          />
        )}
      </svg>
      <figcaption>
        <b>{label}</b>
        {level !== null && (
          <strong>
            {feet(level)} ft {datum}
          </strong>
        )}
        {high !== null && (
          <span className="day-high-key">Day’s predicted high {feet(high)} ft</span>
        )}
        <span>
          {reference} · {datum}
        </span>
      </figcaption>
    </figure>
  );
}
